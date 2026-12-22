#!/usr/bin/env python3
"""Deterministic, backup-safe CLI for querying and modifying Family Tree data.

Designed so even small/local language models can perform safe, accurate edits
with a single command instead of hand-editing data.js.

Uses Python standard library plus macOS sips for photo resizing. Works with
data.js stored directly inside a directory (e.g. iCloud Drive/Family Tree/data.js)
or under <dir>/db/data.js.
"""

from __future__ import annotations

import argparse
import datetime as dt
import difflib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from collections import deque
from dataclasses import dataclass
from pathlib import Path
from typing import Any

MAX_BACKUPS = 30
MAX_PHOTO_WIDTH = 480
PHOTO_DUPLICATE_SUFFIX = re.compile(r"^(?P<base>.+?)(?: \((?P<paren>\d+)\)| (?P<spaced>\d+))$")
HEADER_COMMENT = """/* ============================================================================
 * Family Tree — Pure Database (no runtime logic)
 *
 * - branches: display order & labels for ancestral roots
 * - primaryParents: which parent anchors a couple when both spouses connect
 * - people: couples/individuals grouped by branch in birth order
 *
 * Derived fields (gender defaults, calling, fallback color, image path,
 * "Expired" life suffix, validation) are computed by scripts/graph.js.
 * ============================================================================ */
"""


# ---------------------------------------------------------------------------
# Errors & Helpers
# ---------------------------------------------------------------------------


class CliError(Exception):
    """User-facing error with optional exit code."""

    def __init__(self, message: str, exit_code: int = 1, details: dict[str, Any] | None = None):
        super().__init__(message)
        self.exit_code = exit_code
        self.details = details or {}


def is_placeholder_name(name: str | None) -> bool:
    cleaned = re.sub(r"^Lt\.\s+", "", str(name or ""), flags=re.IGNORECASE).strip().lower()
    if not cleaned:
        return True
    if cleaned in {"unknown", "unnamed", "?", "tbd", "n/a", "na", "none"}:
        return True
    return bool(re.match(r"^(unknown|unnamed)\s+(parent|father|mother|ancestor|person|spouse)\b", cleaned))


def is_placeholder_branch_label(label: str | None) -> bool:
    cleaned = str(label or "").strip().lower()
    return not cleaned or cleaned in {"unknown branch", "unnamed branch", "branch"}


def extract_surname(name: str | None) -> str:
    if is_placeholder_name(name):
        return ""
    cleaned = re.sub(r"^Lt\.\s+", "", str(name or ""), flags=re.IGNORECASE).strip()
    parts = [p for p in cleaned.split() if p]
    return parts[-1] if len(parts) >= 2 else ""


def normalize_gender(value: str | None, default: str | None = None) -> str:
    if value is None or str(value).strip() == "":
        if default:
            return default
        raise CliError("Gender is required (use male/boy/son/man or female/girl/daughter/woman).")
    low = str(value).strip().lower()
    if low in {"m", "male", "boy", "son", "man", "father", "husband", "brother", "uncle"}:
        return "Male"
    if low in {"f", "female", "girl", "daughter", "woman", "mother", "wife", "sister", "aunt"}:
        return "Female"
    raise CliError(f"Unrecognized gender '{value}'. Use 'male' or 'female'.")


def flip_gender(gender: str) -> str:
    return "Female" if gender == "Male" else "Male"


def slugify_id(name: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "", name.lower())
    return base or "person"


def parse_list_arg(raw: str | None) -> list[str]:
    if not raw:
        return []
    # Support "R,B,H,K", "R -> B -> H -> K", "R→B→H→K", or "R B H K"
    if "," in raw or "->" in raw or "→" in raw or ";" in raw:
        parts = re.split(r"[,;]|->|→", raw)
    else:
        parts = raw.split()
    return [p.strip() for p in parts if p.strip()]


def parse_bool_flag(raw: str) -> bool:
    low = raw.strip().lower()
    if low in {"true", "1", "yes", "y"}:
        return True
    if low in {"false", "0", "no", "n"}:
        return False
    raise CliError(f"Expected true or false, got '{raw}'.")


def parse_relative_date(expr: str, today: dt.date | None = None) -> dt.date:
    base = today or dt.date.today()
    low = re.sub(r"\s+", " ", expr.strip().lower())
    if low == "today":
        return base
    if low == "yesterday":
        return base - dt.timedelta(days=1)
    if low in {"day before yesterday", "2 days ago"}:
        return base - dt.timedelta(days=2)
    m = re.fullmatch(r"(\d+)\s+days?\s+ago", low)
    if m:
        return base - dt.timedelta(days=int(m.group(1)))
    m = re.fullmatch(r"(\d+)\s+weeks?\s+ago", low)
    if m:
        return base - dt.timedelta(weeks=int(m.group(1)))
    if low == "last month":
        first = base.replace(day=1)
        prev = first - dt.timedelta(days=1)
        return prev.replace(day=min(base.day, prev.day))
    if low == "last year":
        try:
            return base.replace(year=base.year - 1)
        except ValueError:
            return base.replace(year=base.year - 1, day=28)
    raise CliError(
        f"Unrecognized relative date '{expr}'. "
        "Supported: today, yesterday, 'N days ago', 'N weeks ago', 'last month', 'last year'."
    )


def format_life_with_expiry(existing_life: str | None, expiry_token: str) -> str:
    life = (existing_life or "").strip()
    if not life:
        return expiry_token
    # Replace an existing Expired... segment if present; keep other notes (e.g. Retired).
    parts = [p.strip() for p in re.split(r",\s*", life) if p.strip()]
    kept = [p for p in parts if not re.match(r"^exp(?:ired)?\b", p, flags=re.IGNORECASE)]
    kept.append(expiry_token)
    return ", ".join(kept)


def find_repo_root() -> Path:
    # .agents/skills/family-tree-core/scripts/family_tree_cli.py -> repo root is 4 parents up
    here = Path(__file__).resolve()
    for parent in here.parents:
        if (parent / "scripts" / "graph.js").is_file() or (parent / ".git").exists():
            return parent
    return Path.cwd()


def resolve_db_paths(explicit: str | None) -> tuple[Path, Path]:
    """Return (db_dir, data_js_path)."""
    candidates: list[Path] = []
    if explicit:
        raw = Path(explicit).expanduser()
        if raw.is_file():
            return raw.resolve().parent, raw.resolve()
        candidates.extend([raw, raw / "db"])
    else:
        env_db = os.environ.get("FAMILY_TREE_DB")
        if env_db:
            raw = Path(env_db).expanduser()
            if raw.is_file():
                return raw.resolve().parent, raw.resolve()
            candidates.extend([raw, raw / "db"])
        repo_root = find_repo_root()
        candidates.extend([Path.cwd() / "db", repo_root / "db"])

    for cand in candidates:
        try:
            data_file = cand / "data.js"
            if data_file.is_file():
                return cand.resolve(), data_file.resolve()
        except OSError:
            continue

    hint = explicit or "env FAMILY_TREE_DB or ./db"
    raise CliError(
        f"Could not find data.js ({hint}). Pass --db \"/path/to/Family Tree\" or link ./db."
    )


# ---------------------------------------------------------------------------
# Minimal JS Object Literal Parser (comments, unquoted keys, trailing commas)
# ---------------------------------------------------------------------------


class _JsParser:
    def __init__(self, text: str):
        self.text = text
        self.n = len(text)
        self.pos = 0

    def _skip_ws_and_comments(self) -> None:
        text, n = self.text, self.n
        while self.pos < n:
            ch = text[self.pos]
            if ch in " \t\r\n\ufeff":
                self.pos += 1
            elif ch == "/" and self.pos + 1 < n and text[self.pos + 1] == "/":
                self.pos += 2
                while self.pos < n and text[self.pos] != "\n":
                    self.pos += 1
            elif ch == "/" and self.pos + 1 < n and text[self.pos + 1] == "*":
                end = text.find("*/", self.pos + 2)
                if end == -1:
                    raise CliError("Unterminated block comment in data.js.")
                self.pos = end + 2
            else:
                break

    def _parse_string(self) -> str:
        quote = self.text[self.pos]
        self.pos += 1
        out: list[str] = []
        escapes = {
            "n": "\n",
            "r": "\r",
            "t": "\t",
            "\\": "\\",
            '"': '"',
            "'": "'",
            "b": "\b",
            "f": "\f",
        }
        while self.pos < self.n:
            ch = self.text[self.pos]
            self.pos += 1
            if ch == quote:
                return "".join(out)
            if ch == "\\":
                if self.pos >= self.n:
                    raise CliError("Unterminated escape sequence in data.js.")
                nxt = self.text[self.pos]
                self.pos += 1
                if nxt == "u" and self.pos + 4 <= self.n:
                    hex_val = self.text[self.pos : self.pos + 4]
                    out.append(chr(int(hex_val, 16)))
                    self.pos += 4
                else:
                    out.append(escapes.get(nxt, nxt))
            else:
                out.append(ch)
        raise CliError("Unterminated string literal in data.js.")

    def _parse_identifier(self) -> str:
        start = self.pos
        while self.pos < self.n and (self.text[self.pos].isalnum() or self.text[self.pos] in "_$"):
            self.pos += 1
        if self.pos == start:
            raise CliError(f"Expected identifier at position {self.pos} in data.js.")
        return self.text[start : self.pos]

    def _parse_number(self) -> int | float:
        m = re.match(r"-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?", self.text[self.pos :])
        if not m:
            raise CliError(f"Invalid number at position {self.pos} in data.js.")
        raw = m.group(0)
        self.pos += len(raw)
        if "." in raw or "e" in raw.lower():
            return float(raw)
        return int(raw)

    def parse_value(self) -> Any:
        self._skip_ws_and_comments()
        if self.pos >= self.n:
            raise CliError("Unexpected end of data.js while parsing value.")
        ch = self.text[self.pos]
        if ch == "{":
            return self.parse_object()
        if ch == "[":
            return self.parse_array()
        if ch in ('"', "'"):
            return self._parse_string()
        if ch == "-" or ch.isdigit():
            return self._parse_number()
        ident = self._parse_identifier()
        if ident == "true":
            return True
        if ident == "false":
            return False
        if ident == "null":
            return None
        raise CliError(f"Unsupported literal '{ident}' at position {self.pos} in data.js.")

    def parse_object(self) -> dict[str, Any]:
        self.pos += 1  # consume '{'
        obj: dict[str, Any] = {}
        while True:
            self._skip_ws_and_comments()
            if self.pos >= self.n:
                raise CliError("Unterminated object in data.js.")
            if self.text[self.pos] == "}":
                self.pos += 1
                return obj
            if self.text[self.pos] in ('"', "'"):
                key = self._parse_string()
            else:
                key = self._parse_identifier()
            self._skip_ws_and_comments()
            if self.pos >= self.n or self.text[self.pos] != ":":
                raise CliError(f"Expected ':' after key '{key}' in data.js.")
            self.pos += 1
            obj[key] = self.parse_value()
            self._skip_ws_and_comments()
            if self.pos < self.n and self.text[self.pos] == ",":
                self.pos += 1
                continue
            if self.pos < self.n and self.text[self.pos] == "}":
                self.pos += 1
                return obj
            raise CliError(f"Expected ',' or '}}' after key '{key}' in data.js.")

    def parse_array(self) -> list[Any]:
        self.pos += 1  # consume '['
        arr: list[Any] = []
        while True:
            self._skip_ws_and_comments()
            if self.pos >= self.n:
                raise CliError("Unterminated array in data.js.")
            if self.text[self.pos] == "]":
                self.pos += 1
                return arr
            arr.append(self.parse_value())
            self._skip_ws_and_comments()
            if self.pos < self.n and self.text[self.pos] == ",":
                self.pos += 1
                continue
            if self.pos < self.n and self.text[self.pos] == "]":
                self.pos += 1
                return arr
            raise CliError(f"Expected ',' or ']' at position {self.pos} in data.js.")


def parse_data_js(text: str) -> dict[str, Any]:
    # Strip leading assignment like `const FAMILY_DB = { ... };`
    m = re.search(r"\b(?:const|let|var)\s+FAMILY_DB\s*=\s*|window\.FAMILY_DB\s*=\s*", text)
    if not m:
        raise CliError("Could not find 'const FAMILY_DB = ...' assignment in data.js.")
    parser = _JsParser(text)
    parser.pos = m.end()
    data = parser.parse_value()
    if isinstance(data, list):
        data = {"imageDir": "db/images", "branches": [], "primaryParents": {}, "people": data}
    if not isinstance(data, dict):
        raise CliError("FAMILY_DB must be an object.")
    data.setdefault("imageDir", "db/images")
    data.setdefault("branches", [])
    data.setdefault("primaryParents", {})
    data.setdefault("people", [])
    return data


def _js_key(key: str) -> str:
    if re.fullmatch(r"[A-Za-z_$][A-Za-z0-9_$]*", key):
        return key
    return json.dumps(key, ensure_ascii=False)


def _format_person_obj(person: dict[str, Any], indent: str) -> str:
    # Keep canonical field ordering for clean diffs.
    order = ["id", "name", "nickname", "gender", "parent", "kids", "life", "late", "spouse"]
    keys = [k for k in order if k in person] + [k for k in person if k not in order]
    lines: list[str] = []
    inner = indent + "    "
    for k in keys:
        v = person[k]
        if k == "spouse" and isinstance(v, dict):
            spouse_str = _format_person_obj(v, inner)
            lines.append(f"{inner}{_js_key(k)}: {spouse_str}")
        elif k == "kids" and isinstance(v, list):
            if not v:
                continue
            arr = ", ".join(json.dumps(str(item), ensure_ascii=False) for item in v)
            lines.append(f"{inner}{_js_key(k)}: [{arr}]")
        else:
            lines.append(f"{inner}{_js_key(k)}: {json.dumps(v, ensure_ascii=False)}")
    body = ",\n".join(lines)
    return "{\n" + body + "\n" + indent + "}"


def serialize_data_js(db: dict[str, Any]) -> str:
    """Serialize FAMILY_DB cleanly, grouped by branch."""
    groups = group_units_by_branch(db)
    lines: list[str] = [HEADER_COMMENT.rstrip(), "", "const FAMILY_DB = {"]

    lines.append(f"    imageDir: {json.dumps(db.get('imageDir', 'db/images'), ensure_ascii=False)},")
    if "useImages" in db:
        lines.append(f"    useImages: {json.dumps(bool(db['useImages']))},")

    # Preserve any extra top-level keys beyond standard schema.
    standard_top = {"imageDir", "useImages", "branches", "primaryParents", "people"}
    for extra_k, extra_v in db.items():
        if extra_k not in standard_top:
            lines.append(f"    {_js_key(extra_k)}: {json.dumps(extra_v, ensure_ascii=False)},")

    lines.append("")
    branches = db.get("branches") or []
    if branches:
        lines.append("    branches: [")
        for i, b in enumerate(branches):
            comma = "," if i < len(branches) - 1 else ""
            lines.append(
                f'        {{ rootId: {json.dumps(b["rootId"], ensure_ascii=False)}, '
                f'label: {json.dumps(b["label"], ensure_ascii=False)} }}{comma}'
            )
        lines.append("    ],")
    else:
        lines.append("    branches: [],")

    lines.append("")
    pp = db.get("primaryParents") or {}
    if pp:
        lines.append("    primaryParents: {")
        pp_items = list(pp.items())
        for i, (k, v) in enumerate(pp_items):
            comma = "," if i < len(pp_items) - 1 else ""
            lines.append(f"        {_js_key(k)}: {json.dumps(v, ensure_ascii=False)}{comma}")
        lines.append("    },")
    else:
        lines.append("    primaryParents: {},")

    lines.append("")
    lines.append("    people: [")

    emitted_units = 0
    total_units = sum(len(u) for _, u in groups)
    for label, units in groups:
        if not units:
            continue
        unit_word = "unit" if len(units) == 1 else "units"
        lines.append("        // ----------------------------------------------------------------")
        lines.append(f"        // {label} ({len(units)} {unit_word})")
        lines.append("        // ----------------------------------------------------------------")
        for unit in units:
            emitted_units += 1
            comma = "," if emitted_units < total_units else ""
            formatted = _format_person_obj(unit, "        ")
            lines.append(f"        {formatted}{comma}")
        if emitted_units < total_units:
            lines.append("")

    lines.append("    ]")
    lines.append("};")
    lines.append("")
    return "\n".join(lines)


# ---------------------------------------------------------------------------
# Graph Indexing, Branch Labeling & Validation
# ---------------------------------------------------------------------------


@dataclass
class PersonRef:
    person: dict[str, Any]
    unit: dict[str, Any]
    is_spouse: bool
    gender: str


def index_db(db: dict[str, Any]) -> tuple[dict[str, PersonRef], dict[str, dict[str, Any]], dict[str, str]]:
    """Return (by_person_id, by_unit_id, unit_id_of)."""
    by_person: dict[str, PersonRef] = {}
    by_unit: dict[str, dict[str, Any]] = {}
    unit_id_of: dict[str, str] = {}

    for unit in db.get("people", []):
        uid = unit["id"]
        primary_gender = unit.get("gender") or "Male"
        by_unit[uid] = unit
        unit_id_of[uid] = uid
        by_person[uid] = PersonRef(person=unit, unit=unit, is_spouse=False, gender=primary_gender)
        spouse = unit.get("spouse")
        if isinstance(spouse, dict) and spouse.get("id"):
            sid = spouse["id"]
            unit_id_of[sid] = uid
            by_person[sid] = PersonRef(
                person=spouse,
                unit=unit,
                is_spouse=True,
                gender=flip_gender(primary_gender),
            )
    return by_person, by_unit, unit_id_of


def build_unit_edges(db: dict[str, Any]) -> tuple[dict[str, list[str]], dict[str, list[str]], dict[tuple[str, str], list[str]]]:
    """Return (parent_units, child_units, child_person_ids_for_edge)."""
    by_person, by_unit, unit_id_of = index_db(db)
    parent_units: dict[str, list[str]] = {uid: [] for uid in by_unit}
    child_units: dict[str, list[str]] = {uid: [] for uid in by_unit}
    edge_children: dict[tuple[str, str], list[str]] = {}

    def link(child_uid: str, parent_raw: str, child_pid: str) -> None:
        p_uid = unit_id_of.get(parent_raw)
        if not p_uid or p_uid == child_uid:
            return
        if p_uid not in parent_units[child_uid]:
            parent_units[child_uid].append(p_uid)
            child_units[p_uid].append(child_uid)
        edge_children.setdefault((p_uid, child_uid), [])
        if child_pid not in edge_children[(p_uid, child_uid)]:
            edge_children[(p_uid, child_uid)].append(child_pid)

    for unit in db.get("people", []):
        uid = unit["id"]
        if unit.get("parent"):
            link(uid, unit["parent"], uid)
        spouse = unit.get("spouse")
        if isinstance(spouse, dict) and spouse.get("parent"):
            link(uid, spouse["parent"], spouse["id"])

    for unit in db.get("people", []):
        uid = unit["id"]
        for kid_id in unit.get("kids") or []:
            k_uid = unit_id_of.get(kid_id)
            if k_uid and k_uid != uid:
                link(k_uid, uid, kid_id)

    return parent_units, child_units, edge_children


def get_roots(db: dict[str, Any]) -> list[str]:
    parent_units, _, _ = build_unit_edges(db)
    branch_order = [b["rootId"] for b in db.get("branches", []) if b.get("rootId")]
    roots = [u["id"] for u in db.get("people", []) if not parent_units.get(u["id"])]

    def sort_key(rid: str) -> tuple[int, int, str]:
        if rid in branch_order:
            return (0, branch_order.index(rid), rid)
        return (1, 0, rid)

    roots.sort(key=sort_key)
    return roots


def infer_branch_label(db: dict[str, Any], root_id: str) -> str:
    """Infer '<Surname> Branch' for a root unit (handles virtual unnamed parents)."""
    by_person, by_unit, unit_id_of = index_db(db)
    _, child_units, edge_children = build_unit_edges(db)
    root = by_unit.get(root_id)
    if not root:
        return "Unnamed Branch"

    direct = extract_surname(root.get("name"))
    if direct:
        return f"{direct} Branch"
    spouse = root.get("spouse")
    if isinstance(spouse, dict):
        sp_surname = extract_surname(spouse.get("name"))
        if sp_surname:
            return f"{sp_surname} Branch"
    if not is_placeholder_name(root.get("name")):
        return f"{root['name'].strip().split()[-1]} Branch"
    if isinstance(spouse, dict) and not is_placeholder_name(spouse.get("name")):
        return f"{spouse['name'].strip().split()[-1]} Branch"

    # Descendant surnames are not evidence of the surnames of an unnamed
    # parent couple. Keep virtual roots explicitly unknown instead of
    # presenting an inferred descendant surname as the parents' branch.
    if is_placeholder_name(root.get("name")) and (
        not isinstance(spouse, dict) or is_placeholder_name(spouse.get("name"))
    ):
        return "Unknown Branch"

    def ordered_child_units(uid: str) -> list[str]:
        ordered: list[str] = []
        uobj = by_unit.get(uid)
        if uobj:
            for kid_id in uobj.get("kids") or []:
                kuid = unit_id_of.get(kid_id)
                if kuid and kuid not in ordered:
                    ordered.append(kuid)
        for kuid in child_units.get(uid, []):
            if kuid not in ordered:
                ordered.append(kuid)
        return ordered

    def find_surname_bfs(male_only: bool, include_spouses: bool) -> str:
        visited = {root_id}
        queue = deque([root_id])
        while queue:
            uid = queue.popleft()
            for kuid in ordered_child_units(uid):
                if kuid in visited:
                    continue
                kunit = by_unit.get(kuid)
                if not kunit:
                    continue
                cids = edge_children.get((uid, kuid), [])
                child_ref = by_person.get(cids[0]) if cids else by_person.get(kuid)
                if male_only and child_ref and child_ref.gender != "Male":
                    continue
                if child_ref:
                    sn = extract_surname(child_ref.person.get("name"))
                    if sn:
                        return sn
                if include_spouses and child_ref and kunit["id"] != child_ref.person["id"]:
                    sn = extract_surname(kunit.get("name"))
                    if sn:
                        return sn
                visited.add(kuid)
                queue.append(kuid)
        return ""

    for male_only, inc_spouses in ((True, False), (False, False), (False, True)):
        sn = find_surname_bfs(male_only, inc_spouses)
        if sn:
            return f"{sn} Branch"
    return "Unknown Branch"


def sync_branch_labels(db: dict[str, Any]) -> list[str]:
    """Ensure every root has a branch entry, inferring labels only for new entries."""
    roots = get_roots(db)
    existing = {b["rootId"]: b["label"] for b in db.get("branches", []) if b.get("rootId")}
    changes: list[str] = []
    new_branches: list[dict[str, str]] = []

    for rid in roots:
        if rid in existing:
            label = existing[rid]
        else:
            label = infer_branch_label(db, rid)
            changes.append(f"Added branch entry for '{rid}': '{label}'")
        new_branches.append({"rootId": rid, "label": label})

    db["branches"] = new_branches
    return changes


def group_units_by_branch(db: dict[str, Any]) -> list[tuple[str, list[dict[str, Any]]]]:
    """Order units cleanly in DFS birth order under each branch root."""
    _, by_unit, unit_id_of = index_db(db)
    parent_units, child_units, _ = build_unit_edges(db)
    primary_parents = db.get("primaryParents") or {}

    primary_parent_of: dict[str, str] = {}
    for uid, ps in parent_units.items():
        if not ps:
            continue
        pref = primary_parents.get(uid)
        primary_parent_of[uid] = pref if pref in ps else ps[0]

    tree_kids: dict[str, list[str]] = {uid: [] for uid in by_unit}
    for uid, unit in by_unit.items():
        ordered: list[str] = []
        seen: set[str] = set()
        for kid_id in unit.get("kids") or []:
            kuid = unit_id_of.get(kid_id)
            if kuid and primary_parent_of.get(kuid) == uid and kuid not in seen:
                ordered.append(kuid)
                seen.add(kuid)
        for kuid in child_units.get(uid, []):
            if primary_parent_of.get(kuid) == uid and kuid not in seen:
                ordered.append(kuid)
                seen.add(kuid)
        tree_kids[uid] = ordered

    branch_labels = {b["rootId"]: b["label"] for b in db.get("branches", [])}
    roots = get_roots(db)
    visited: set[str] = set()
    groups: list[tuple[str, list[dict[str, Any]]]] = []

    def dfs(uid: str, bucket: list[dict[str, Any]]) -> None:
        if uid in visited or uid not in by_unit:
            return
        visited.add(uid)
        bucket.append(by_unit[uid])
        for kuid in tree_kids.get(uid, []):
            dfs(kuid, bucket)

    for rid in roots:
        bucket: list[dict[str, Any]] = []
        dfs(rid, bucket)
        label = branch_labels.get(rid, "Unnamed Branch")
        groups.append((label, bucket))

    # Any disconnected/cyclic leftovers get preserved at the end rather than dropped.
    leftovers = [u for u in db.get("people", []) if u["id"] not in visited]
    if leftovers:
        groups.append(("Unassigned", leftovers))
    return groups


def unique_id(db: dict[str, Any], seed: str, fallback: str = "person") -> str:
    by_person, _, _ = index_db(db)
    existing = set(by_person.keys())
    base = slugify_id(seed) if seed else fallback
    if base not in existing:
        return base
    i = 2
    while f"{base}{i}" in existing:
        i += 1
    return f"{base}{i}"


def resolve_person(db: dict[str, Any], query: str) -> PersonRef:
    by_person, by_unit, _ = index_db(db)
    q = query.strip()
    if not q:
        raise CliError("Person query cannot be empty.")
    q_low = q.lower()

    # 1. Exact ID match (case-sensitive) — avoids hijacking capitalized name queries
    #    like "Alex" when multiple people share that name (ids "alex", "alex2").
    if q in by_person:
        return by_person[q]

    # 2. Exact full name match
    exact_name = [r for r in by_person.values() if (r.person.get("name") or "").strip().lower() == q_low]
    if len(exact_name) == 1:
        return exact_name[0]
    if len(exact_name) > 1:
        raise _ambiguous_error(q, exact_name, by_person)

    # 3. Case-insensitive ID match (only if not ambiguous by exact full name)
    for pid, ref in by_person.items():
        if pid.lower() == q_low:
            return ref

    # 3. Exact nickname match
    exact_nick = [r for r in by_person.values() if (r.person.get("nickname") or "").strip().lower() == q_low]
    if len(exact_nick) == 1:
        return exact_nick[0]
    if len(exact_nick) > 1:
        raise _ambiguous_error(q, exact_nick, by_person)

    # 4. Exact first-name match
    first_match = [
        r for r in by_person.values()
        if (r.person.get("name") or "").strip().split()[:1]
        and (r.person.get("name") or "").strip().split()[0].lower() == q_low
    ]
    if len(first_match) == 1:
        return first_match[0]
    if len(first_match) > 1:
        raise _ambiguous_error(q, first_match, by_person)

    # 5. Substring match on id / name / nickname
    sub = [
        r for r in by_person.values()
        if q_low in r.person["id"].lower()
        or q_low in (r.person.get("name") or "").lower()
        or q_low in (r.person.get("nickname") or "").lower()
    ]
    if len(sub) == 1:
        return sub[0]
    if len(sub) > 1:
        raise _ambiguous_error(q, sub, by_person)

    # 6. Suggestions on zero match
    candidates = sorted({r.person.get("name", "") for r in by_person.values() if r.person.get("name")})
    suggestions = difflib.get_close_matches(q, candidates, n=5, cutoff=0.45)
    hint = f" Did you mean: {', '.join(suggestions)}?" if suggestions else ""
    raise CliError(f"Person '{query}' not found.{hint}", exit_code=2)


def describe_ref(ref: PersonRef, by_person: dict[str, PersonRef]) -> str:
    p = ref.person
    parts = [f"id={p['id']}", f"name={p.get('name', '')}", f"gender={ref.gender}"]
    if p.get("nickname"):
        parts.append(f"nick={p['nickname']}")
    if p.get("parent") and p["parent"] in by_person:
        parts.append(f"parent={by_person[p['parent']].person.get('name')} ({p['parent']})")
    if not ref.is_spouse and isinstance(ref.unit.get("spouse"), dict):
        parts.append(f"spouse={ref.unit['spouse'].get('name')}")
    elif ref.is_spouse:
        parts.append(f"spouse={ref.unit.get('name')}")
    if p.get("life"):
        parts.append(f"life={p['life']}")
    return " | ".join(parts)


def _ambiguous_error(query: str, matches: list[PersonRef], by_person: dict[str, PersonRef]) -> CliError:
    lines = [f"Multiple people matched '{query}'. Re-run with the exact ID:"]
    for m in matches[:12]:
        lines.append(f"  - {describe_ref(m, by_person)}")
    return CliError(
        "\n".join(lines),
        exit_code=2,
        details={"candidates": [m.person["id"] for m in matches[:12]]},
    )


def get_parent_unit_of_person(db: dict[str, Any], ref: PersonRef) -> dict[str, Any] | None:
    _, by_unit, unit_id_of = index_db(db)
    pid = ref.person.get("parent")
    if pid and pid in unit_id_of:
        return by_unit[unit_id_of[pid]]
    # Fall back to searching unit.kids
    for unit in db.get("people", []):
        if ref.person["id"] in (unit.get("kids") or []):
            return unit
    return None


def validate_db(db: dict[str, Any]) -> tuple[list[str], list[str]]:
    """Return (errors, warnings)."""
    errors: list[str] = []
    warnings: list[str] = []
    seen_ids: set[str] = set()

    for unit in db.get("people", []):
        uid = unit.get("id")
        if not uid:
            errors.append("Found a unit without an 'id'.")
            continue
        if uid in seen_ids:
            errors.append(f"Duplicate ID '{uid}'.")
        seen_ids.add(uid)
        if not unit.get("name"):
            warnings.append(f"Unit '{uid}' has an empty name.")
        if "gender" in unit and unit["gender"] not in {"Male", "Female"}:
            errors.append(f"Invalid gender '{unit['gender']}' on '{uid}'.")
        spouse = unit.get("spouse")
        if spouse is not None:
            if not isinstance(spouse, dict) or not spouse.get("id"):
                errors.append(f"Malformed spouse object on '{uid}'.")
            else:
                sid = spouse["id"]
                if sid in seen_ids:
                    errors.append(f"Duplicate ID '{sid}'.")
                seen_ids.add(sid)
                if not spouse.get("name"):
                    warnings.append(f"Spouse '{sid}' on '{uid}' has an empty name.")

    by_person, by_unit, unit_id_of = index_db(db)

    for unit in db.get("people", []):
        uid = unit["id"]
        if unit.get("parent"):
            if unit["parent"] not in seen_ids:
                errors.append(f"Dangling parent '{unit['parent']}' on '{uid}'.")
            else:
                p_uid = unit_id_of[unit["parent"]]
                if p_uid == uid:
                    errors.append(f"Self-parent link on '{uid}'.")
                elif uid not in (by_unit[p_uid].get("kids") or []):
                    warnings.append(f"Asymmetric link: '{uid}' has parent '{p_uid}', missing from '{p_uid}'.kids.")
        spouse = unit.get("spouse")
        if isinstance(spouse, dict) and spouse.get("parent"):
            sid = spouse["id"]
            if spouse["parent"] not in seen_ids:
                errors.append(f"Dangling parent '{spouse['parent']}' on spouse '{sid}'.")
            else:
                p_uid = unit_id_of[spouse["parent"]]
                if p_uid == uid:
                    errors.append(f"Self-parent link on spouse '{sid}'.")
                elif sid not in (by_unit[p_uid].get("kids") or []):
                    warnings.append(f"Asymmetric link: spouse '{sid}' has parent '{p_uid}', missing from '{p_uid}'.kids.")
        for kid_id in unit.get("kids") or []:
            if kid_id not in seen_ids:
                errors.append(f"Dangling kid '{kid_id}' on '{uid}'.")
            else:
                k_ref = by_person[kid_id]
                if not k_ref.person.get("parent"):
                    warnings.append(f"Asymmetric link: '{uid}'.kids includes '{kid_id}', but '{kid_id}'.parent is missing.")

    for b in db.get("branches", []):
        rid = b.get("rootId")
        if rid not in by_unit:
            warnings.append(f"Branch entry references unknown rootId '{rid}'.")

    for child_id, pref in (db.get("primaryParents") or {}).items():
        if child_id not in by_unit:
            warnings.append(f"primaryParents key '{child_id}' is not a unit ID.")
        if pref not in by_unit:
            warnings.append(f"primaryParents value '{pref}' for '{child_id}' is not a unit ID.")

    # Detect directed cycles in parent -> child unit graph.
    _, child_units, _ = build_unit_edges(db)
    color: dict[str, int] = {uid: 0 for uid in by_unit}

    def has_cycle(u: str) -> bool:
        color[u] = 1
        for v in child_units.get(u, []):
            if color[v] == 1:
                errors.append(f"Cycle detected involving '{u}' -> '{v}'.")
                return True
            if color[v] == 0 and has_cycle(v):
                return True
        color[u] = 2
        return False

    for uid in by_unit:
        if color[uid] == 0:
            has_cycle(uid)

    return errors, warnings


# ---------------------------------------------------------------------------
# Shortest Path (mirrors scripts/graph.js)
# ---------------------------------------------------------------------------


def find_shortest_path(db: dict[str, Any], from_id: str, to_id: str) -> list[dict[str, str | None]] | None:
    by_person, _, _ = index_db(db)
    if from_id not in by_person or to_id not in by_person:
        return None
    if from_id == to_id:
        return [{"id": from_id, "name": by_person[from_id].person.get("name"), "relation": None}]

    adj: dict[str, list[tuple[str, str]]] = {pid: [] for pid in by_person}

    def push(a: str, b: str, rel: str) -> None:
        if a == b or a not in adj or b not in adj:
            return
        if not any(nb == b for nb, _ in adj[a]):
            adj[a].append((b, rel))

    parent_units, child_units, edge_children = build_unit_edges(db)
    for unit in db.get("people", []):
        uid = unit["id"]
        uref = by_person[uid]
        spouse = unit.get("spouse")
        if isinstance(spouse, dict) and spouse.get("id") in by_person:
            sref = by_person[spouse["id"]]
            push(uid, sref.person["id"], "HUSBAND" if sref.gender == "Male" else "WIFE")
            push(sref.person["id"], uid, "HUSBAND" if uref.gender == "Male" else "WIFE")
        kid_ids = set(unit.get("kids") or [])
        for cuid in child_units.get(uid, []):
            for cid in edge_children.get((uid, cuid), []):
                kid_ids.add(cid)
        for kid_id in kid_ids:
            kref = by_person.get(kid_id)
            if not kref:
                continue
            kid_rel = "SON" if kref.gender == "Male" else "DAUGHTER"
            p1_rel = "FATHER" if uref.gender == "Male" else "MOTHER"
            push(uid, kid_id, kid_rel)
            push(kid_id, uid, p1_rel)
            if isinstance(spouse, dict) and spouse.get("id") in by_person:
                sref = by_person[spouse["id"]]
                p2_rel = "FATHER" if sref.gender == "Male" else "MOTHER"
                push(sref.person["id"], kid_id, kid_rel)
                push(kid_id, sref.person["id"], p2_rel)

    prev: dict[str, tuple[str, str] | None] = {from_id: None}
    q = deque([from_id])
    found = False
    while q and not found:
        cur = q.popleft()
        for nb, rel in adj[cur]:
            if nb in prev:
                continue
            prev[nb] = (cur, rel)
            if nb == to_id:
                found = True
                break
            q.append(nb)

    if not found:
        return None
    hops: list[dict[str, str | None]] = []
    cur: str | None = to_id
    while cur is not None:
        step = prev[cur]
        hops.append({"id": cur, "name": by_person[cur].person.get("name"), "relation": step[1] if step else None})
        cur = step[0] if step else None
    hops.reverse()
    return hops


# ---------------------------------------------------------------------------
# Backup & Atomic Save
# ---------------------------------------------------------------------------


def load_db(explicit_db: str | None) -> tuple[Path, Path, dict[str, Any]]:
    db_dir, data_path = resolve_db_paths(explicit_db)
    text = data_path.read_text(encoding="utf-8")
    return db_dir, data_path, parse_data_js(text)


def backup_file(db_dir: Path, data_path: Path) -> Path:
    backup_dir = db_dir / "backups"
    backup_dir.mkdir(parents=True, exist_ok=True)
    stamp = dt.datetime.now().strftime("%Y%m%d-%H%M%S-%f")
    dest = backup_dir / f"data-{stamp}.js"
    shutil.copy2(data_path, dest)
    # Trim oldest backups beyond MAX_BACKUPS
    backups = sorted(backup_dir.glob("data-*.js"))
    for old in backups[:-MAX_BACKUPS]:
        old.unlink(missing_ok=True)
    return dest


def save_db(db_dir: Path, data_path: Path, db: dict[str, Any], dry_run: bool = False) -> Path | None:
    errors, _ = validate_db(db)
    if errors:
        raise CliError("Refusing to save invalid database:\n  - " + "\n  - ".join(errors))
    content = serialize_data_js(db)
    # Round-trip sanity check before touching disk.
    parse_data_js(content)
    if dry_run:
        return None
    bpath = backup_file(db_dir, data_path)
    fd, tmp_name = tempfile.mkstemp(prefix=".data-", suffix=".js.tmp", dir=str(data_path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(content)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp_name, data_path)
    except Exception:
        Path(tmp_name).unlink(missing_ok=True)
        raise
    return bpath


# ---------------------------------------------------------------------------
# Core Mutation Primitives (reusable across commands)
# ---------------------------------------------------------------------------


def ensure_kids_list(unit: dict[str, Any]) -> list[str]:
    if not isinstance(unit.get("kids"), list):
        unit["kids"] = []
    return unit["kids"]


def insert_kid_id(unit: dict[str, Any], kid_id: str, position: str = "end") -> None:
    kids = ensure_kids_list(unit)
    if kid_id in kids:
        return
    if position == "end":
        kids.append(kid_id)
    elif position == "start":
        kids.insert(0, kid_id)
    elif position.startswith("before:"):
        ref_id = position[7:]
        if ref_id in kids:
            kids.insert(kids.index(ref_id), kid_id)
        else:
            kids.append(kid_id)
    elif position.startswith("after:"):
        ref_id = position[6:]
        if ref_id in kids:
            kids.insert(kids.index(ref_id) + 1, kid_id)
        else:
            kids.append(kid_id)
    elif position.isdigit():
        idx = max(0, min(len(kids), int(position)))
        kids.insert(idx, kid_id)
    else:
        raise CliError(f"Invalid position '{position}'. Use start, end, before:<id>, after:<id>, or index.")


def create_person_unit(
    db: dict[str, Any],
    name: str,
    gender: str,
    parent_unit_id: str | None = None,
    nickname: str | None = None,
    life: str | None = None,
    late: bool = False,
    spouse_name: str | None = None,
) -> dict[str, Any]:
    pid = unique_id(db, name)
    unit: dict[str, Any] = {"id": pid, "name": name.strip()}
    if nickname:
        unit["nickname"] = nickname.strip()
    if gender != "Male":
        unit["gender"] = gender
    if parent_unit_id:
        unit["parent"] = parent_unit_id
    if life:
        unit["life"] = life.strip()
    if late:
        unit["late"] = True
    db["people"].append(unit)
    if spouse_name:
        sid = unique_id(db, spouse_name)
        unit["spouse"] = {"id": sid, "name": spouse_name.strip()}
    return unit


def add_child_impl(
    db: dict[str, Any],
    parent_ref: PersonRef,
    name: str,
    gender: str,
    nickname: str | None = None,
    life: str | None = None,
    late: bool = False,
    position: str = "end",
    spouse_name: str | None = None,
) -> tuple[dict[str, Any], list[str]]:
    parent_unit = parent_ref.unit
    child_unit = create_person_unit(
        db,
        name=name,
        gender=gender,
        parent_unit_id=parent_unit["id"],
        nickname=nickname,
        life=life,
        late=late,
        spouse_name=spouse_name,
    )
    insert_kid_id(parent_unit, child_unit["id"], position=position)
    branch_notes = sync_branch_labels(db)
    return child_unit, branch_notes


def create_virtual_parents_for(db: dict[str, Any], ref: PersonRef) -> tuple[dict[str, Any], list[str]]:
    """Create a virtual unnamed couple unit above `ref` (which has no parents yet)."""
    father_id = unique_id(db, f"unknown_{ref.person['id']}", fallback="unknown")
    # Make sure spouse id is distinct after adding father unit
    virtual_unit: dict[str, Any] = {
        "id": father_id,
        "name": "Unknown",
        "kids": [ref.person["id"]],
    }
    db["people"].append(virtual_unit)
    mother_id = unique_id(db, f"unknown_mother_{ref.person['id']}", fallback="unknownmother")
    virtual_unit["spouse"] = {"id": mother_id, "name": "Unknown"}

    ref.person["parent"] = father_id

    # If `ref` was a root with a branch entry, migrate branch slot to virtual_unit.
    if not ref.is_spouse:
        for b in db.get("branches", []):
            if b.get("rootId") == ref.unit["id"]:
                b["rootId"] = father_id
                # When a real parent is added, replace the placeholder label with its surname.
                if is_placeholder_branch_label(b.get("label")):
                    b["label"] = infer_branch_label(db, father_id)
                break

    branch_notes = sync_branch_labels(db)
    return virtual_unit, branch_notes


def add_parent_impl(
    db: dict[str, Any],
    child_ref: PersonRef,
    name: str,
    role: str = "parent",
    gender: str | None = None,
    nickname: str | None = None,
    life: str | None = None,
    late: bool = False,
) -> tuple[dict[str, Any], str, list[str]]:
    role_low = role.strip().lower()
    if role_low == "father":
        desired_gender = "Male"
    elif role_low == "mother":
        desired_gender = "Female"
    else:
        desired_gender = normalize_gender(gender, default="Male") if gender else None

    existing_parent_unit = get_parent_unit_of_person(db, child_ref)
    if existing_parent_unit:
        by_person, _, _ = index_db(db)
        p_primary = existing_parent_unit
        p_primary_gender = p_primary.get("gender") or "Male"
        p_spouse = p_primary.get("spouse") if isinstance(p_primary.get("spouse"), dict) else None
        p_spouse_gender = flip_gender(p_primary_gender) if p_spouse else None

        target: dict[str, Any] | None = None
        action_note = ""

        if desired_gender is not None:
            if p_primary_gender == desired_gender and is_placeholder_name(p_primary.get("name")):
                target = p_primary
                action_note = f"Replaced unnamed placeholder '{p_primary['id']}'"
            elif p_spouse and p_spouse_gender == desired_gender and is_placeholder_name(p_spouse.get("name")):
                target = p_spouse
                action_note = f"Replaced unnamed placeholder '{p_spouse['id']}'"
            elif not p_spouse and p_primary_gender != desired_gender:
                sid = unique_id(db, name)
                p_spouse = {"id": sid, "name": name.strip()}
                if nickname:
                    p_spouse["nickname"] = nickname.strip()
                if life:
                    p_spouse["life"] = life.strip()
                if late:
                    p_spouse["late"] = True
                p_primary["spouse"] = p_spouse
                branch_notes = sync_branch_labels(db)
                return p_spouse, f"Added {desired_gender.lower()} spouse to parent unit '{p_primary['id']}'", branch_notes
            elif p_primary_gender == desired_gender:
                raise CliError(
                    f"'{child_ref.person.get('name')}' already has a {desired_gender.lower()} parent: "
                    f"{p_primary.get('name')} ({p_primary['id']}). Use 'update' to rename them."
                )
            elif p_spouse and p_spouse_gender == desired_gender:
                raise CliError(
                    f"'{child_ref.person.get('name')}' already has a {desired_gender.lower()} parent: "
                    f"{p_spouse.get('name')} ({p_spouse['id']}). Use 'update' to rename them."
                )
        else:
            if is_placeholder_name(p_primary.get("name")):
                target = p_primary
                action_note = f"Replaced unnamed placeholder '{p_primary['id']}'"
            elif p_spouse and is_placeholder_name(p_spouse.get("name")):
                target = p_spouse
                action_note = f"Replaced unnamed placeholder '{p_spouse['id']}'"
            elif not p_spouse:
                sid = unique_id(db, name)
                p_spouse = {"id": sid, "name": name.strip()}
                if nickname:
                    p_spouse["nickname"] = nickname.strip()
                if life:
                    p_spouse["life"] = life.strip()
                if late:
                    p_spouse["late"] = True
                p_primary["spouse"] = p_spouse
                branch_notes = sync_branch_labels(db)
                return p_spouse, f"Added spouse to parent unit '{p_primary['id']}'", branch_notes
            else:
                raise CliError(
                    f"'{child_ref.person.get('name')}' already has both parents: "
                    f"{p_primary.get('name')} & {p_spouse.get('name')}."
                )

        assert target is not None
        target["name"] = name.strip()
        if nickname:
            target["nickname"] = nickname.strip()
        if life:
            target["life"] = life.strip()
        if late:
            target["late"] = True
        branch_notes = sync_branch_labels(db)
        return target, action_note, branch_notes

    # No parent unit yet: create one above child_ref.
    g = desired_gender or "Male"
    if g == "Female":
        # Convention: keep father as unit primary (Male), mother as spouse so couple card order stays consistent.
        father_id = unique_id(db, f"unknown_{child_ref.person['id']}", fallback="unknown")
        parent_unit: dict[str, Any] = {
            "id": father_id,
            "name": "Unknown",
            "kids": [child_ref.person["id"]],
        }
        db["people"].append(parent_unit)
        mother_id = unique_id(db, name)
        mother: dict[str, Any] = {"id": mother_id, "name": name.strip()}
        if nickname:
            mother["nickname"] = nickname.strip()
        if life:
            mother["life"] = life.strip()
        if late:
            mother["late"] = True
        parent_unit["spouse"] = mother
        child_ref.person["parent"] = father_id
        if not child_ref.is_spouse:
            for b in db.get("branches", []):
                if b.get("rootId") == child_ref.unit["id"]:
                    b["rootId"] = father_id
                    break
        branch_notes = sync_branch_labels(db)
        return mother, f"Created parent unit '{father_id}' with unnamed father and mother '{name}'", branch_notes

    parent_unit = create_person_unit(
        db,
        name=name,
        gender="Male",
        nickname=nickname,
        life=life,
        late=late,
    )
    parent_unit["kids"] = [child_ref.person["id"]]
    child_ref.person["parent"] = parent_unit["id"]
    if not child_ref.is_spouse:
        for b in db.get("branches", []):
            if b.get("rootId") == child_ref.unit["id"]:
                b["rootId"] = parent_unit["id"]
                break
    branch_notes = sync_branch_labels(db)
    return parent_unit, f"Created parent unit '{parent_unit['id']}' above '{child_ref.person['id']}'", branch_notes


def add_sibling_impl(
    db: dict[str, Any],
    ref: PersonRef,
    name: str,
    gender: str,
    nickname: str | None = None,
    life: str | None = None,
    late: bool = False,
    position: str = "end",
    spouse_name: str | None = None,
) -> tuple[dict[str, Any], bool, dict[str, Any], list[str]]:
    """Add a sibling to `ref`, creating virtual unnamed parents if `ref` has none."""
    parent_unit = get_parent_unit_of_person(db, ref)
    created_virtual = False
    branch_notes: list[str] = []
    if parent_unit is None:
        parent_unit, notes = create_virtual_parents_for(db, ref)
        branch_notes.extend(notes)
        created_virtual = True

    if position == "elder":
        pos = f"before:{ref.person['id']}"
    elif position == "younger":
        pos = f"after:{ref.person['id']}"
    else:
        pos = position

    sib_unit = create_person_unit(
        db,
        name=name,
        gender=gender,
        parent_unit_id=parent_unit["id"],
        nickname=nickname,
        life=life,
        late=late,
        spouse_name=spouse_name,
    )
    insert_kid_id(parent_unit, sib_unit["id"], position=pos)
    branch_notes.extend(sync_branch_labels(db))
    return sib_unit, created_virtual, parent_unit, branch_notes


def format_kids_sequence(db: dict[str, Any], parent_unit: dict[str, Any]) -> str:
    by_person, _, _ = index_db(db)
    items = []
    for kid_id in parent_unit.get("kids") or []:
        kref = by_person.get(kid_id)
        if kref:
            items.append(f"{kref.person.get('name')} ({kid_id})")
        else:
            items.append(kid_id)
    return " -> ".join(items) if items else "(none)"


def emit(args: argparse.Namespace, message: str, payload: dict[str, Any] | None = None) -> None:
    if args.json:
        out = {"ok": True, "message": message}
        if payload:
            out.update(payload)
        print(json.dumps(out, indent=2, ensure_ascii=False))
    else:
        print(message)


def image_width(path: Path) -> int:
    try:
        result = subprocess.run(
            ["sips", "-g", "pixelWidth", str(path)],
            capture_output=True,
            text=True,
            check=False,
        )
    except OSError as exc:
        raise CliError(f"Could not run macOS 'sips' to inspect '{path.name}': {exc}") from exc
    if result.returncode:
        detail = result.stderr.strip() or result.stdout.strip()
        raise CliError(f"Could not read image width for '{path.name}': {detail}")
    match = re.search(r"pixelWidth:\s*(\d+)", result.stdout)
    if not match:
        raise CliError(f"Could not determine image width for '{path.name}'.")
    return int(match.group(1))


def resized_photo_temp(source: Path, max_width: int) -> Path:
    fd, temp_name = tempfile.mkstemp(prefix=f".{source.stem}.", suffix=".jpg", dir=source.parent)
    os.close(fd)
    temp_path = Path(temp_name)
    keep_temp = False
    try:
        try:
            result = subprocess.run(
                [
                    "sips", "-s", "format", "jpeg",
                    "--resampleWidth", str(max_width),
                    str(source), "--out", str(temp_path),
                ],
                capture_output=True,
                text=True,
                check=False,
            )
        except OSError as exc:
            raise CliError(f"Could not run macOS 'sips' to resize '{source.name}': {exc}") from exc
        if result.returncode:
            detail = result.stderr.strip() or result.stdout.strip()
            raise CliError(f"Could not resize '{source.name}': {detail}")
        if image_width(temp_path) > max_width:
            raise CliError(f"Resized photo '{source.name}' still exceeds {max_width}px wide.")
        keep_temp = True
        return temp_path
    finally:
        if not keep_temp:
            temp_path.unlink(missing_ok=True)


# ---------------------------------------------------------------------------
# Command Handlers
# ---------------------------------------------------------------------------


def cmd_find(args: argparse.Namespace) -> None:
    _, _, db = load_db(args.db)
    by_person, _, _ = index_db(db)
    q = args.query.strip().lower()
    matches = [
        r for r in by_person.values()
        if q in r.person["id"].lower()
        or q in (r.person.get("name") or "").lower()
        or q in (r.person.get("nickname") or "").lower()
    ]
    if not matches:
        emit(args, f"No matches for '{args.query}'.", {"matches": []})
        return
    lines = [f"Found {len(matches)} match(es) for '{args.query}':"]
    for m in matches:
        lines.append(f"  - {describe_ref(m, by_person)}")
    emit(args, "\n".join(lines), {"matches": [m.person["id"] for m in matches]})


def cmd_show(args: argparse.Namespace) -> None:
    _, _, db = load_db(args.db)
    by_person, _, _ = index_db(db)
    ref = resolve_person(db, args.person)
    p = ref.person
    parent_unit = get_parent_unit_of_person(db, ref)
    spouse_obj = ref.unit.get("spouse") if not ref.is_spouse else ref.unit
    siblings = [kid for kid in (parent_unit.get("kids") or [])] if parent_unit else []
    kids = ref.unit.get("kids") or []

    lines = [
        f"Name:     {p.get('name')}" + (f" (Late)" if p.get("late") else ""),
        f"ID:       {p['id']}",
        f"Gender:   {ref.gender}",
    ]
    if p.get("nickname"):
        lines.append(f"Nickname: {p['nickname']}")
    if p.get("life"):
        lines.append(f"Life:     {p['life']}")
    if spouse_obj:
        lines.append(f"Spouse:   {spouse_obj.get('name')} ({spouse_obj['id']})")
    if parent_unit:
        ps = parent_unit.get("name", "")
        if isinstance(parent_unit.get("spouse"), dict):
            ps += f" & {parent_unit['spouse'].get('name', '')}"
        lines.append(f"Parents:  {ps} (unit: {parent_unit['id']})")
        lines.append(f"Siblings: {format_kids_sequence(db, parent_unit)}")
    else:
        lines.append("Parents:  (none / root)")
    if kids:
        lines.append(f"Children: {format_kids_sequence(db, ref.unit)}")
    else:
        lines.append("Children: (none)")

    emit(
        args,
        "\n".join(lines),
        {
            "id": p["id"],
            "person": p,
            "gender": ref.gender,
            "parentUnitId": parent_unit["id"] if parent_unit else None,
            "siblings": siblings,
            "kids": list(kids),
        },
    )


def cmd_kids(args: argparse.Namespace) -> None:
    _, _, db = load_db(args.db)
    ref = resolve_person(db, args.parent)
    seq = format_kids_sequence(db, ref.unit)
    emit(args, f"Children of {ref.unit.get('name')} ({ref.unit['id']}): {seq}", {"kids": list(ref.unit.get("kids") or [])})


def cmd_siblings(args: argparse.Namespace) -> None:
    _, _, db = load_db(args.db)
    ref = resolve_person(db, args.person)
    parent_unit = get_parent_unit_of_person(db, ref)
    if not parent_unit:
        emit(args, f"{ref.person.get('name')} has no recorded parents/siblings yet.", {"siblings": []})
        return
    seq = format_kids_sequence(db, parent_unit)
    emit(args, f"Siblings (under {parent_unit['id']}): {seq}", {"parentUnitId": parent_unit["id"], "siblings": list(parent_unit.get("kids") or [])})


def cmd_path(args: argparse.Namespace) -> None:
    _, _, db = load_db(args.db)
    r1 = resolve_person(db, args.origin)
    r2 = resolve_person(db, args.target)
    hops = find_shortest_path(db, r1.person["id"], r2.person["id"])
    if not hops:
        emit(args, f"No connection found between {r1.person.get('name')} and {r2.person.get('name')}.", {"hops": []})
        return
    if len(hops) == 1:
        emit(args, f"Same person: {r1.person.get('name')} ({r1.person['id']})", {"hops": hops, "steps": 0})
        return
    parts = [f"{hops[0]['name']}"]
    for h in hops[1:]:
        parts.append(f"--[{h['relation']}]--> {h['name']}")
    emit(args, f"{len(hops) - 1} step(s): " + " ".join(parts), {"hops": hops, "steps": len(hops) - 1})


def cmd_branches(args: argparse.Namespace) -> None:
    _, _, db = load_db(args.db)
    groups = group_units_by_branch(db)
    roots = get_roots(db)
    lines = ["Branches:"]
    payload_branches = []
    for rid, (label, units) in zip(roots, groups):
        lines.append(f"  - {label} (rootId={rid}, units={len(units)})")
        payload_branches.append({"rootId": rid, "label": label, "units": len(units)})
    emit(args, "\n".join(lines), {"branches": payload_branches})


def cmd_stats(args: argparse.Namespace) -> None:
    _, _, db = load_db(args.db)
    by_person, by_unit, _ = index_db(db)
    late_count = sum(1 for r in by_person.values() if r.person.get("late"))
    unknown_count = sum(1 for r in by_person.values() if is_placeholder_name(r.person.get("name")))
    nick_count = sum(1 for r in by_person.values() if r.person.get("nickname"))
    branches = get_roots(db)
    stats = {
        "units": len(by_unit),
        "people": len(by_person),
        "branches": len(branches),
        "late": late_count,
        "unknownPlaceholders": unknown_count,
        "withNicknames": nick_count,
    }
    msg = (
        f"Units: {stats['units']} | People: {stats['people']} | Branches: {stats['branches']} | "
        f"Late: {stats['late']} | Unnamed placeholders: {stats['unknownPlaceholders']} | "
        f"With nicknames: {stats['withNicknames']}"
    )
    emit(args, msg, {"stats": stats})


def cmd_validate(args: argparse.Namespace) -> None:
    _, _, db = load_db(args.db)
    errors, warnings = validate_db(db)
    lines = []
    if not errors and not warnings:
        lines.append("Database is valid with 0 errors and 0 warnings.")
    else:
        lines.append(f"Validation finished: {len(errors)} error(s), {len(warnings)} warning(s).")
        for e in errors:
            lines.append(f"  ERROR: {e}")
        for w in warnings:
            lines.append(f"  WARN:  {w}")
    emit(args, "\n".join(lines), {"errors": errors, "warnings": warnings})
    if errors:
        sys.exit(1)


def cmd_backups(args: argparse.Namespace) -> None:
    db_dir, _ = resolve_db_paths(args.db)
    bdir = db_dir / "backups"
    files = sorted(bdir.glob("data-*.js"), reverse=True) if bdir.is_dir() else []
    if not files:
        emit(args, "No backups found yet.", {"backups": []})
        return
    lines = [f"Backups ({len(files)}):"]
    for f in files:
        lines.append(f"  - {f.name}")
    emit(args, "\n".join(lines), {"backups": [f.name for f in files]})


def cmd_restore(args: argparse.Namespace) -> None:
    db_dir, data_path = resolve_db_paths(args.db)
    bdir = db_dir / "backups"
    files = sorted(bdir.glob("data-*.js")) if bdir.is_dir() else []
    if not files:
        raise CliError("No backups available to restore.")
    if args.backup:
        target = bdir / args.backup
        if not target.is_file():
            raise CliError(f"Backup '{args.backup}' not found.")
    else:
        target = files[-1]
    if args.dry_run:
        emit(args, f"[dry-run] Would restore {target.name} -> data.js", {"backup": target.name})
        return
    backup_file(db_dir, data_path)
    shutil.copy2(target, data_path)
    emit(args, f"Restored {target.name} to data.js.", {"backup": target.name})


def cmd_add_child(args: argparse.Namespace) -> None:
    db_dir, data_path, db = load_db(args.db)
    parent_ref = resolve_person(db, args.parent)
    gender = normalize_gender(args.gender)
    child, bnotes = add_child_impl(
        db,
        parent_ref,
        name=args.name,
        gender=gender,
        nickname=args.nickname,
        life=args.life,
        late=args.late,
        position=args.position,
        spouse_name=args.spouse_name,
    )
    save_db(db_dir, data_path, db, dry_run=args.dry_run)
    prefix = "[dry-run] " if args.dry_run else ""
    lines = [
        f"{prefix}Added {gender} child '{child['name']}' (id={child['id']}) to {parent_ref.unit.get('name')} ({parent_ref.unit['id']}).",
        f"Children now: {format_kids_sequence(db, parent_ref.unit)}",
    ] + bnotes
    emit(args, "\n".join(lines), {"addedId": child["id"], "branchUpdates": bnotes})


def cmd_add_children(args: argparse.Namespace) -> None:
    db_dir, data_path, db = load_db(args.db)
    parent_ref = resolve_person(db, args.parent)
    names = parse_list_arg(args.names)
    if not names:
        raise CliError("--names must list at least one child.")
    boys = {n.lower() for n in parse_list_arg(args.boys)}
    girls = {n.lower() for n in parse_list_arg(args.girls)}
    overlap = boys & girls
    if overlap:
        raise CliError(f"Name(s) listed in both --boys and --girls: {', '.join(sorted(overlap))}")

    # Infer default gender for unlisted children:
    # - only --boys given -> rest are Female
    # - only --girls given -> rest are Male
    # - explicit --default-gender overrides
    if args.default_gender:
        rest_gender = normalize_gender(args.default_gender)
    elif boys and not girls:
        rest_gender = "Female"
    elif girls and not boys:
        rest_gender = "Male"
    else:
        raise CliError(
            "Cannot infer gender for unlisted children. Pass --boys \"...\", --girls \"...\", or --default-gender male|female."
        )

    added: list[dict[str, str]] = []
    branch_notes: list[str] = []
    for name in names:
        low = name.lower()
        if low in boys:
            g = "Male"
        elif low in girls:
            g = "Female"
        else:
            g = rest_gender
        child, bnotes = add_child_impl(db, parent_ref, name=name, gender=g)
        added.append({"id": child["id"], "name": child["name"], "gender": g})
        branch_notes.extend(bnotes)

    save_db(db_dir, data_path, db, dry_run=args.dry_run)
    prefix = "[dry-run] " if args.dry_run else ""
    summary = ", ".join(f"{a['name']} ({a['gender']}, id={a['id']})" for a in added)
    lines = [
        f"{prefix}Added {len(added)} children to {parent_ref.unit.get('name')} ({parent_ref.unit['id']}): {summary}.",
        f"Children now: {format_kids_sequence(db, parent_ref.unit)}",
    ] + list(dict.fromkeys(branch_notes))
    emit(args, "\n".join(lines), {"added": added, "branchUpdates": list(dict.fromkeys(branch_notes))})


def cmd_add_spouse(args: argparse.Namespace) -> None:
    db_dir, data_path, db = load_db(args.db)
    ref = resolve_person(db, args.person)
    if ref.is_spouse:
        raise CliError(f"'{ref.person.get('name')}' already has a spouse: '{ref.unit.get('name')}' ({ref.unit['id']}).")
    if isinstance(ref.unit.get("spouse"), dict):
        raise CliError(
            f"'{ref.person.get('name')}' already has a spouse: '{ref.unit['spouse'].get('name')}' ({ref.unit['spouse']['id']})."
        )

    desired_gender = normalize_gender(args.gender) if args.gender else flip_gender(ref.gender)
    if desired_gender == ref.gender:
        raise CliError(
            f"Spouse gender '{desired_gender}' matches '{ref.person.get('name')}' ({ref.gender}); "
            "the current Family Tree couple card flips gender automatically."
        )

    sid = unique_id(db, args.name)
    spouse_obj: dict[str, Any] = {"id": sid, "name": args.name.strip()}
    if args.nickname:
        spouse_obj["nickname"] = args.nickname.strip()
    if args.life:
        spouse_obj["life"] = args.life.strip()
    if args.late:
        spouse_obj["late"] = True
    ref.unit["spouse"] = spouse_obj

    bnotes = sync_branch_labels(db)
    save_db(db_dir, data_path, db, dry_run=args.dry_run)
    prefix = "[dry-run] " if args.dry_run else ""
    lines = [
        f"{prefix}Added spouse '{spouse_obj['name']}' ({desired_gender}, id={sid}) to '{ref.unit.get('name')}' ({ref.unit['id']})."
    ] + bnotes
    emit(args, "\n".join(lines), {"addedId": sid, "branchUpdates": bnotes})


def cmd_add_parent(args: argparse.Namespace) -> None:
    db_dir, data_path, db = load_db(args.db)
    child_ref = resolve_person(db, args.person)
    parent_obj, note, bnotes = add_parent_impl(
        db,
        child_ref,
        name=args.name,
        role=args.role,
        gender=args.gender,
        nickname=args.nickname,
        life=args.life,
        late=args.late,
    )
    save_db(db_dir, data_path, db, dry_run=args.dry_run)
    prefix = "[dry-run] " if args.dry_run else ""
    lines = [f"{prefix}{note}: '{parent_obj['name']}' (id={parent_obj['id']})."] + bnotes
    emit(args, "\n".join(lines), {"personId": parent_obj["id"], "branchUpdates": bnotes})


def cmd_add_inlaw(args: argparse.Namespace) -> None:
    db_dir, data_path, db = load_db(args.db)
    by_person, _, _ = index_db(db)
    ref = resolve_person(db, args.person)
    rel = args.relation.strip().lower().replace("_", "-")

    spouse_id: str | None = None
    if ref.is_spouse:
        spouse_id = ref.unit["id"]
    elif isinstance(ref.unit.get("spouse"), dict):
        spouse_id = ref.unit["spouse"]["id"]

    if rel in {"mother-in-law", "father-in-law", "brother-in-law", "sister-in-law"}:
        if not spouse_id or spouse_id not in by_person:
            raise CliError(
                f"'{ref.person.get('name')}' has no spouse recorded, so '{rel}' cannot be attached yet. "
                "Add the spouse first with 'add-spouse'."
            )
        spouse_ref = by_person[spouse_id]
        if rel in {"mother-in-law", "father-in-law"}:
            role = "mother" if rel == "mother-in-law" else "father"
            parent_obj, note, bnotes = add_parent_impl(
                db,
                spouse_ref,
                name=args.name,
                role=role,
                nickname=args.nickname,
                life=args.life,
                late=args.late,
            )
            save_db(db_dir, data_path, db, dry_run=args.dry_run)
            prefix = "[dry-run] " if args.dry_run else ""
            lines = [
                f"{prefix}Added {rel} of '{ref.person.get('name')}' (via spouse '{spouse_ref.person.get('name')}'): "
                f"'{parent_obj['name']}' (id={parent_obj['id']}). {note}."
            ] + bnotes
            emit(args, "\n".join(lines), {"personId": parent_obj["id"], "viaSpouse": spouse_id, "branchUpdates": bnotes})
            return

        sib_gender = "Male" if rel == "brother-in-law" else "Female"
        sib_unit, created_virtual, parent_unit, bnotes = add_sibling_impl(
            db,
            spouse_ref,
            name=args.name,
            gender=sib_gender,
            nickname=args.nickname,
            life=args.life,
            late=args.late,
        )
        save_db(db_dir, data_path, db, dry_run=args.dry_run)
        prefix = "[dry-run] " if args.dry_run else ""
        virt_note = f" Created virtual unnamed parents '{parent_unit['id']}'." if created_virtual else ""
        lines = [
            f"{prefix}Added {rel} of '{ref.person.get('name')}' (sibling of spouse '{spouse_ref.person.get('name')}'): "
            f"'{sib_unit['name']}' (id={sib_unit['id']}).{virt_note}"
        ] + bnotes
        emit(args, "\n".join(lines), {"personId": sib_unit["id"], "viaSpouse": spouse_id, "createdVirtualParents": created_virtual, "branchUpdates": bnotes})
        return

    if rel in {"son-in-law", "daughter-in-law"}:
        kids = ref.unit.get("kids") or []
        eligible = []
        target_kid_gender = "Female" if rel == "son-in-law" else "Male"
        for kid_id in kids:
            kr = by_person.get(kid_id)
            if kr and kr.gender == target_kid_gender and not kr.is_spouse and not isinstance(kr.unit.get("spouse"), dict):
                eligible.append(kr)
        if len(eligible) == 1:
            kid = eligible[0]
            sid = unique_id(db, args.name)
            sp = {"id": sid, "name": args.name.strip()}
            if args.nickname:
                sp["nickname"] = args.nickname.strip()
            if args.life:
                sp["life"] = args.life.strip()
            if args.late:
                sp["late"] = True
            kid.unit["spouse"] = sp
            bnotes = sync_branch_labels(db)
            save_db(db_dir, data_path, db, dry_run=args.dry_run)
            prefix = "[dry-run] " if args.dry_run else ""
            lines = [f"{prefix}Added {rel} '{sp['name']}' (id={sid}) as spouse of '{kid.person.get('name')}'."] + bnotes
            emit(args, "\n".join(lines), {"personId": sid, "viaChild": kid.person["id"], "branchUpdates": bnotes})
            return
        raise CliError(
            f"Cannot uniquely choose which child marries '{args.name}' as {rel}. "
            "Use 'add-spouse --person <child_id> --name ...' directly."
        )

    raise CliError(
        f"Unsupported in-law relation '{args.relation}'. "
        "Use mother-in-law, father-in-law, brother-in-law, sister-in-law, son-in-law, or daughter-in-law."
    )


def cmd_add_sibling(args: argparse.Namespace) -> None:
    db_dir, data_path, db = load_db(args.db)
    ref = resolve_person(db, args.person)
    gender = normalize_gender(args.gender)
    position = "elder" if args.elder else ("younger" if args.younger else args.position)
    sib_unit, created_virtual, parent_unit, bnotes = add_sibling_impl(
        db,
        ref,
        name=args.name,
        gender=gender,
        nickname=args.nickname,
        life=args.life,
        late=args.late,
        position=position,
        spouse_name=args.spouse_name,
    )
    save_db(db_dir, data_path, db, dry_run=args.dry_run)
    prefix = "[dry-run] " if args.dry_run else ""
    lines = [
        f"{prefix}Added {gender} sibling '{sib_unit['name']}' (id={sib_unit['id']}) for '{ref.person.get('name')}'.",
    ]
    if created_virtual:
        lines.append(f"Created virtual unnamed parents unit '{parent_unit['id']}' above '{ref.person['id']}' and '{sib_unit['id']}'.")
    lines.append(f"Siblings now: {format_kids_sequence(db, parent_unit)}")
    lines.extend(bnotes)
    emit(
        args,
        "\n".join(lines),
        {
            "addedId": sib_unit["id"],
            "parentUnitId": parent_unit["id"],
            "createdVirtualParents": created_virtual,
            "branchUpdates": bnotes,
        },
    )


def cmd_add_aunt_uncle(args: argparse.Namespace) -> None:
    db_dir, data_path, db = load_db(args.db)
    ref = resolve_person(db, args.person)
    gender = normalize_gender(args.gender)
    side = (args.side or "").strip().lower()

    parent_unit = get_parent_unit_of_person(db, ref)
    created_virtual_parents = False
    bnotes: list[str] = []
    if parent_unit is None:
        parent_unit, notes = create_virtual_parents_for(db, ref)
        bnotes.extend(notes)
        created_virtual_parents = True

    by_person, _, _ = index_db(db)
    p_primary = by_person[parent_unit["id"]]
    p_spouse = by_person.get(parent_unit["spouse"]["id"]) if isinstance(parent_unit.get("spouse"), dict) else None

    if side == "paternal":
        chosen = p_primary if p_primary.gender == "Male" else p_spouse
    elif side == "maternal":
        chosen = p_primary if p_primary.gender == "Female" else p_spouse
    elif side == "":
        # Prefer whichever parent already has parents recorded (bloodline link); else default to unit primary.
        if p_spouse and get_parent_unit_of_person(db, p_spouse) and not get_parent_unit_of_person(db, p_primary):
            chosen = p_spouse
        else:
            chosen = p_primary
    else:
        raise CliError(f"Invalid --side '{args.side}'. Use 'paternal' or 'maternal'.")

    if chosen is None:
        # Missing spouse on the requested side -> add unnamed spouse placeholder so aunt/uncle attaches properly.
        role = "father" if side == "paternal" else "mother"
        new_p, _, notes = add_parent_impl(db, ref, name="Unknown", role=role)
        bnotes.extend(notes)
        by_person, _, _ = index_db(db)
        chosen = by_person[new_p["id"]]

    rel_unit, created_virtual_gp, gp_unit, notes2 = add_sibling_impl(
        db,
        chosen,
        name=args.name,
        gender=gender,
        nickname=args.nickname,
        life=args.life,
        late=args.late,
    )
    bnotes.extend(notes2)
    bnotes = list(dict.fromkeys(bnotes))
    save_db(db_dir, data_path, db, dry_run=args.dry_run)

    prefix = "[dry-run] " if args.dry_run else ""
    label = "aunt" if gender == "Female" else "uncle"
    side_label = "paternal" if chosen.gender == "Male" else "maternal"
    lines = [
        f"{prefix}Added {side_label} {label} '{rel_unit['name']}' (id={rel_unit['id']}) for '{ref.person.get('name')}' "
        f"(sibling of '{chosen.person.get('name')}')."
    ]
    if created_virtual_parents:
        lines.append(f"Created virtual unnamed parents unit '{parent_unit['id']}' for '{ref.person['id']}'.")
    if created_virtual_gp:
        lines.append(f"Created virtual unnamed grandparents unit '{gp_unit['id']}' above '{chosen.person['id']}' and '{rel_unit['id']}'.")
    lines.append(f"Parent's siblings now: {format_kids_sequence(db, gp_unit)}")
    lines.extend(bnotes)
    emit(
        args,
        "\n".join(lines),
        {
            "addedId": rel_unit["id"],
            "viaParentId": chosen.person["id"],
            "grandparentUnitId": gp_unit["id"],
            "createdVirtualParents": created_virtual_parents,
            "createdVirtualGrandparents": created_virtual_gp,
            "branchUpdates": bnotes,
        },
    )


def cmd_add_root(args: argparse.Namespace) -> None:
    db_dir, data_path, db = load_db(args.db)
    gender = normalize_gender(args.gender, default="Male")
    unit = create_person_unit(
        db,
        name=args.name,
        gender=gender,
        nickname=args.nickname,
        life=args.life,
        late=args.late,
        spouse_name=args.spouse_name,
    )
    label = args.branch_label or infer_branch_label(db, unit["id"])
    db.setdefault("branches", []).append({"rootId": unit["id"], "label": label})
    bnotes = sync_branch_labels(db)
    save_db(db_dir, data_path, db, dry_run=args.dry_run)
    prefix = "[dry-run] " if args.dry_run else ""
    emit(args, f"{prefix}Added root '{unit['name']}' (id={unit['id']}, branch='{label}').", {"addedId": unit["id"], "branchLabel": label})


def cmd_update(args: argparse.Namespace) -> None:
    db_dir, data_path, db = load_db(args.db)
    ref = resolve_person(db, args.person)
    p = ref.person
    changes: list[str] = []

    if args.name is not None:
        old = p.get("name", "")
        p["name"] = args.name.strip()
        changes.append(f"name: '{old}' -> '{p['name']}'")

    if args.surname is not None:
        surname = args.surname.strip()
        old = p.get("name", "").strip()
        parts = old.split()
        if is_placeholder_name(old):
            raise CliError(f"Cannot set only surname on unnamed placeholder '{old}'. Pass --name with full name.")
        if len(parts) >= 2:
            parts[-1] = surname
            p["name"] = " ".join(parts)
        else:
            p["name"] = f"{old} {surname}" if surname else old
        changes.append(f"name: '{old}' -> '{p['name']}'")

    if args.clear_nickname:
        if p.pop("nickname", None) is not None:
            changes.append("cleared nickname")
    elif args.nickname is not None:
        old = p.get("nickname")
        p["nickname"] = args.nickname.strip()
        changes.append(f"nickname: {old!r} -> {p['nickname']!r}")

    if args.clear_life:
        if p.pop("life", None) is not None:
            changes.append("cleared life")
    elif args.life is not None:
        old = p.get("life")
        p["life"] = args.life.strip()
        changes.append(f"life: {old!r} -> {p['life']!r}")

    if args.gender is not None:
        new_g = normalize_gender(args.gender)
        if ref.is_spouse:
            raise CliError("Spouse gender is inferred as the opposite of the primary unit. Update the primary unit's gender if needed.")
        if new_g == "Male":
            p.pop("gender", None)
        else:
            p["gender"] = new_g
        changes.append(f"gender -> {new_g}")

    if args.late is not None:
        flag = parse_bool_flag(args.late)
        if flag:
            p["late"] = True
        else:
            p.pop("late", None)
        changes.append(f"late -> {flag}")

    if not changes:
        raise CliError("No changes specified. Pass --name, --surname, --nickname, --life, --gender, or --late.")

    bnotes = sync_branch_labels(db)
    save_db(db_dir, data_path, db, dry_run=args.dry_run)
    prefix = "[dry-run] " if args.dry_run else ""
    lines = [f"{prefix}Updated '{p['id']}': " + "; ".join(changes)] + bnotes
    emit(args, "\n".join(lines), {"id": p["id"], "changes": changes, "branchUpdates": bnotes})


def cmd_mark_deceased(args: argparse.Namespace) -> None:
    db_dir, data_path, db = load_db(args.db)
    ref = resolve_person(db, args.person)
    p = ref.person

    if args.date:
        # Validate ISO date format YYYY-MM-DD
        dt.date.fromisoformat(args.date.strip())
        expiry = f"Expired.{args.date.strip()}"
    elif args.relative:
        resolved = parse_relative_date(args.relative)
        expiry = f"Expired.{resolved.isoformat()}"
    elif args.year:
        if not re.fullmatch(r"\d{4}", str(args.year).strip()):
            raise CliError(f"Expected 4-digit year, got '{args.year}'.")
        expiry = f"Expired.{str(args.year).strip()}"
    elif args.age is not None:
        expiry = f"Expired.{args.age}yo"
    elif args.note:
        expiry = args.note.strip()
        if not re.search(r"exp", expiry, flags=re.IGNORECASE):
            expiry = f"Expired.{expiry}"
    else:
        expiry = "Expired"

    p["late"] = True
    p["life"] = format_life_with_expiry(p.get("life"), expiry)
    save_db(db_dir, data_path, db, dry_run=args.dry_run)
    prefix = "[dry-run] " if args.dry_run else ""
    emit(
        args,
        f"{prefix}Marked '{p.get('name')}' (id={p['id']}) as deceased: late=true, life='{p['life']}'.",
        {"id": p["id"], "late": True, "life": p["life"]},
    )


def _resolve_kid_in_parent(db: dict[str, Any], parent_unit: dict[str, Any], token: str) -> str:
    kids = parent_unit.get("kids") or []
    by_person, _, _ = index_db(db)
    t = token.strip()
    tl = t.lower()
    if t in kids:
        return t
    # Match exact id/name/nick among THIS parent's kids first.
    exact = [
        k for k in kids
        if k.lower() == tl
        or (k in by_person and (by_person[k].person.get("name") or "").strip().lower() == tl)
        or (k in by_person and (by_person[k].person.get("nickname") or "").strip().lower() == tl)
    ]
    if len(exact) == 1:
        return exact[0]
    first = [
        k for k in kids
        if k in by_person
        and (by_person[k].person.get("name") or "").strip().split()[:1]
        and (by_person[k].person.get("name") or "").strip().split()[0].lower() == tl
    ]
    if len(first) == 1:
        return first[0]
    sub = [
        k for k in kids
        if k in by_person and (
            tl in k.lower()
            or tl in (by_person[k].person.get("name") or "").lower()
            or tl in (by_person[k].person.get("nickname") or "").lower()
        )
    ]
    if len(sub) == 1:
        return sub[0]
    available = format_kids_sequence(db, parent_unit)
    raise CliError(f"Could not uniquely match child '{token}' under '{parent_unit['id']}'. Available: {available}", exit_code=2)


def cmd_set_kids_order(args: argparse.Namespace) -> None:
    db_dir, data_path, db = load_db(args.db)
    parent_ref = resolve_person(db, args.parent)
    parent_unit = parent_ref.unit
    kids = list(parent_unit.get("kids") or [])
    if not kids:
        raise CliError(f"'{parent_unit.get('name')}' ({parent_unit['id']}) has no children to reorder.")
    tokens = parse_list_arg(args.order)
    if not tokens:
        raise CliError("--order must list child names or IDs.")

    before = format_kids_sequence(db, parent_unit)
    ordered_ids: list[str] = []
    for tok in tokens:
        kid_id = _resolve_kid_in_parent(db, parent_unit, tok)
        if kid_id in ordered_ids:
            raise CliError(f"Duplicate child '{kid_id}' in --order.")
        ordered_ids.append(kid_id)

    missing = [k for k in kids if k not in ordered_ids]
    if missing and args.strict:
        raise CliError(f"Missing child ID(s) in strict mode: {', '.join(missing)}")
    ordered_ids.extend(missing)

    parent_unit["kids"] = ordered_ids
    after = format_kids_sequence(db, parent_unit)
    save_db(db_dir, data_path, db, dry_run=args.dry_run)
    prefix = "[dry-run] " if args.dry_run else ""
    lines = [
        f"{prefix}Reordered children of '{parent_unit.get('name')}' ({parent_unit['id']}):",
        f"  Before: {before}",
        f"  After:  {after}",
    ]
    emit(args, "\n".join(lines), {"parentUnitId": parent_unit["id"], "before": kids, "after": ordered_ids})


def cmd_place_kid(args: argparse.Namespace) -> None:
    db_dir, data_path, db = load_db(args.db)
    if args.elder and args.younger:
        person_q, before_q, after_q = args.elder, args.younger, None
    elif args.person:
        person_q, before_q, after_q = args.person, args.before, args.after
    else:
        raise CliError("Pass --person <P> with (--before <Q> | --after <Q> | --first | --last | --index N), or --elder <B> --younger <H>.")

    ref = resolve_person(db, person_q)
    parent_unit = get_parent_unit_of_person(db, ref)
    if not parent_unit:
        raise CliError(f"'{ref.person.get('name')}' has no parent unit.")
    kids = list(parent_unit.get("kids") or [])
    before = format_kids_sequence(db, parent_unit)
    pid = ref.person["id"]
    if pid not in kids:
        raise CliError(f"'{pid}' is not listed in '{parent_unit['id']}'.kids.")

    new_kids = [k for k in kids if k != pid]
    if args.first:
        new_kids.insert(0, pid)
    elif args.last:
        new_kids.append(pid)
    elif args.index is not None:
        idx = max(0, min(len(new_kids), args.index))
        new_kids.insert(idx, pid)
    elif before_q:
        anchor_id = _resolve_kid_in_parent(db, parent_unit, before_q)
        if anchor_id == pid:
            raise CliError("Cannot place a person before themselves.")
        new_kids.insert(new_kids.index(anchor_id), pid)
    elif after_q:
        anchor_id = _resolve_kid_in_parent(db, parent_unit, after_q)
        if anchor_id == pid:
            raise CliError("Cannot place a person after themselves.")
        new_kids.insert(new_kids.index(anchor_id) + 1, pid)
    else:
        raise CliError("Specify one of --before, --after, --first, --last, or --index.")

    parent_unit["kids"] = new_kids
    after = format_kids_sequence(db, parent_unit)
    save_db(db_dir, data_path, db, dry_run=args.dry_run)
    prefix = "[dry-run] " if args.dry_run else ""
    lines = [
        f"{prefix}Updated sibling order under '{parent_unit.get('name')}' ({parent_unit['id']}):",
        f"  Before: {before}",
        f"  After:  {after}",
    ]
    emit(args, "\n".join(lines), {"parentUnitId": parent_unit["id"], "before": kids, "after": new_kids})


def cmd_swap_kids(args: argparse.Namespace) -> None:
    db_dir, data_path, db = load_db(args.db)
    ref_a = resolve_person(db, args.a)
    parent_unit = get_parent_unit_of_person(db, ref_a)
    if not parent_unit:
        raise CliError(f"'{ref_a.person.get('name')}' has no parent unit.")
    kid_a = ref_a.person["id"]
    kid_b = _resolve_kid_in_parent(db, parent_unit, args.b)
    kids = list(parent_unit.get("kids") or [])
    before = format_kids_sequence(db, parent_unit)
    ia, ib = kids.index(kid_a), kids.index(kid_b)
    swapped = list(kids)
    swapped[ia], swapped[ib] = swapped[ib], swapped[ia]
    parent_unit["kids"] = swapped
    after = format_kids_sequence(db, parent_unit)
    save_db(db_dir, data_path, db, dry_run=args.dry_run)
    prefix = "[dry-run] " if args.dry_run else ""
    lines = [
        f"{prefix}Swapped '{kid_a}' and '{kid_b}' under '{parent_unit.get('name')}' ({parent_unit['id']}):",
        f"  Before: {before}",
        f"  After:  {after}",
    ]
    emit(args, "\n".join(lines), {"parentUnitId": parent_unit["id"], "before": kids, "after": swapped})


def cmd_reverse_kids(args: argparse.Namespace) -> None:
    db_dir, data_path, db = load_db(args.db)
    parent_ref = resolve_person(db, args.parent)
    parent_unit = parent_ref.unit
    kids = list(parent_unit.get("kids") or [])
    before = format_kids_sequence(db, parent_unit)
    parent_unit["kids"] = list(reversed(kids))
    after = format_kids_sequence(db, parent_unit)
    save_db(db_dir, data_path, db, dry_run=args.dry_run)
    prefix = "[dry-run] " if args.dry_run else ""
    emit(args, f"{prefix}Reversed children of '{parent_unit['id']}':\n  Before: {before}\n  After:  {after}")


def cmd_rename_branch(args: argparse.Namespace) -> None:
    db_dir, data_path, db = load_db(args.db)
    q = args.branch.strip().lower()
    target = None
    for b in db.get("branches", []):
        if b["rootId"].lower() == q or b["label"].lower() == q or q in b["label"].lower():
            target = b
            break
    if not target:
        raise CliError(f"Branch '{args.branch}' not found. Run 'branches' to list available branches.")
    old = target["label"]
    target["label"] = args.label.strip()
    save_db(db_dir, data_path, db, dry_run=args.dry_run)
    prefix = "[dry-run] " if args.dry_run else ""
    emit(args, f"{prefix}Renamed branch '{target['rootId']}': '{old}' -> '{target['label']}'.", {"rootId": target["rootId"], "label": target["label"]})


def cmd_set_primary_parent(args: argparse.Namespace) -> None:
    db_dir, data_path, db = load_db(args.db)
    child_ref = resolve_person(db, args.person)
    parent_ref = resolve_person(db, args.parent)
    db.setdefault("primaryParents", {})[child_ref.unit["id"]] = parent_ref.unit["id"]
    save_db(db_dir, data_path, db, dry_run=args.dry_run)
    prefix = "[dry-run] " if args.dry_run else ""
    emit(args, f"{prefix}Set primary parent of '{child_ref.unit['id']}' to '{parent_ref.unit['id']}'.")


def cmd_set_parents(args: argparse.Namespace) -> None:
    db_dir, data_path, db = load_db(args.db)
    ref = resolve_person(db, args.person)
    new_parent_ref = resolve_person(db, args.parent)
    old_parent_unit = get_parent_unit_of_person(db, ref)
    pid = ref.person["id"]
    if old_parent_unit and pid in (old_parent_unit.get("kids") or []):
        old_parent_unit["kids"] = [k for k in old_parent_unit["kids"] if k != pid]
    ref.person["parent"] = new_parent_ref.unit["id"]
    insert_kid_id(new_parent_ref.unit, pid, position="end")
    if args.primary:
        db.setdefault("primaryParents", {})[ref.unit["id"]] = new_parent_ref.unit["id"]
    bnotes = sync_branch_labels(db)
    save_db(db_dir, data_path, db, dry_run=args.dry_run)
    prefix = "[dry-run] " if args.dry_run else ""
    lines = [f"{prefix}Moved '{ref.person.get('name')}' ({pid}) under parent unit '{new_parent_ref.unit['id']}'."] + bnotes
    emit(args, "\n".join(lines), {"branchUpdates": bnotes})


def cmd_remove(args: argparse.Namespace) -> None:
    db_dir, data_path, db = load_db(args.db)
    ref = resolve_person(db, args.person)
    pid = ref.person["id"]

    if ref.is_spouse:
        del ref.unit["spouse"]
        parent_unit = get_parent_unit_of_person(db, ref)
        if parent_unit and pid in (parent_unit.get("kids") or []):
            parent_unit["kids"] = [k for k in parent_unit["kids"] if k != pid]
    else:
        if (ref.unit.get("kids") or []) and not args.force:
            raise CliError(
                f"'{ref.unit.get('name')}' ({pid}) still has children: {ref.unit['kids']}. "
                "Re-parent them first or pass --force."
            )
        if isinstance(ref.unit.get("spouse"), dict) and not args.force:
            raise CliError(
                f"'{ref.unit.get('name')}' ({pid}) has spouse '{ref.unit['spouse'].get('name')}'. "
                "Pass --force to remove the whole couple unit."
            )
        # Unlink from parent
        parent_unit = get_parent_unit_of_person(db, ref)
        if parent_unit and pid in (parent_unit.get("kids") or []):
            parent_unit["kids"] = [k for k in parent_unit["kids"] if k != pid]
        # Clear dangling parent pointers from kids if --force
        for unit in db.get("people", []):
            if unit.get("parent") == pid:
                unit.pop("parent", None)
            if isinstance(unit.get("spouse"), dict) and unit["spouse"].get("parent") == pid:
                unit["spouse"].pop("parent", None)
        db["people"] = [u for u in db["people"] if u["id"] != pid]
        db["branches"] = [b for b in db.get("branches", []) if b.get("rootId") != pid]
        pp = db.get("primaryParents", {})
        pp.pop(pid, None)
        for k in [k for k, v in pp.items() if v == pid]:
            pp.pop(k, None)

    bnotes = sync_branch_labels(db)
    save_db(db_dir, data_path, db, dry_run=args.dry_run)
    prefix = "[dry-run] " if args.dry_run else ""
    lines = [f"{prefix}Removed '{pid}'."] + bnotes
    emit(args, "\n".join(lines), {"removedId": pid, "branchUpdates": bnotes})


def cmd_repair(args: argparse.Namespace) -> None:
    db_dir, data_path, db = load_db(args.db)
    by_person, by_unit, unit_id_of = index_db(db)
    fixes: list[str] = []

    for unit in db.get("people", []):
        uid = unit["id"]
        # Remove dangling parent / sync missing kid back-reference
        for person in [unit] + ([unit["spouse"]] if isinstance(unit.get("spouse"), dict) else []):
            pid = person.get("parent")
            if pid:
                if pid not in unit_id_of:
                    person.pop("parent", None)
                    fixes.append(f"Removed dangling parent '{pid}' on '{person['id']}'.")
                else:
                    p_unit = by_unit[unit_id_of[pid]]
                    person["parent"] = p_unit["id"]
                    if person["id"] not in ensure_kids_list(p_unit):
                        p_unit["kids"].append(person["id"])
                        fixes.append(f"Added missing kid '{person['id']}' to '{p_unit['id']}'.kids.")
        # Clean dangling / duplicate kids & add missing parent back-reference
        cleaned_kids: list[str] = []
        for kid_id in unit.get("kids") or []:
            if kid_id not in by_person:
                fixes.append(f"Removed dangling kid '{kid_id}' from '{uid}'.")
                continue
            if kid_id in cleaned_kids:
                fixes.append(f"Removed duplicate kid '{kid_id}' from '{uid}'.")
                continue
            cleaned_kids.append(kid_id)
            kref = by_person[kid_id]
            if not kref.person.get("parent"):
                kref.person["parent"] = uid
                fixes.append(f"Added missing parent '{uid}' on '{kid_id}'.")
        if cleaned_kids:
            unit["kids"] = cleaned_kids
        else:
            unit.pop("kids", None)

    fixes.extend(sync_branch_labels(db))
    # Prune invalid primaryParents
    pp = db.get("primaryParents", {})
    for k in list(pp.keys()):
        if k not in by_unit or pp[k] not in by_unit:
            del pp[k]
            fixes.append(f"Removed invalid primaryParents entry '{k}'.")

    save_db(db_dir, data_path, db, dry_run=args.dry_run)
    prefix = "[dry-run] " if args.dry_run else ""
    if not fixes:
        emit(args, f"{prefix}No structural fixes needed (database re-formatted cleanly).", {"fixes": []})
    else:
        emit(args, f"{prefix}Applied {len(fixes)} fix(es):\n  - " + "\n  - ".join(fixes), {"fixes": fixes})


def cmd_check_photos(args: argparse.Namespace) -> None:
    db_dir, _, db = load_db(args.db)
    by_person, _, _ = index_db(db)
    img_dir = db_dir / "images"
    existing_files = {p.stem: p.name for p in img_dir.glob("*.jpg")} if img_dir.is_dir() else {}
    missing = sorted(pid for pid, r in by_person.items() if pid not in existing_files and not is_placeholder_name(r.person.get("name")))
    orphaned = sorted(name for stem, name in existing_files.items() if stem not in by_person)
    lines = [
        f"Images folder: {img_dir}",
        f"Photos present: {len(existing_files)} | Missing (named people): {len(missing)} | Orphaned files: {len(orphaned)}",
    ]
    if orphaned:
        lines.append("Orphaned files: " + ", ".join(orphaned))
    if missing:
        shown = ", ".join(missing[:25])
        extra = f" ... (+{len(missing) - 25} more)" if len(missing) > 25 else ""
        lines.append(f"Missing photos: {shown}{extra}")
    emit(args, "\n".join(lines), {"present": len(existing_files), "missing": missing, "orphaned": orphaned})


def cmd_resize_photos(args: argparse.Namespace) -> None:
    db_dir, _, _ = load_db(args.db)
    img_dir = db_dir / "images"
    photos = sorted(
        (p for p in img_dir.iterdir() if p.is_file() and p.suffix.lower() == ".jpg"),
        key=lambda p: p.name.lower(),
    ) if img_dir.is_dir() else []
    oversized = [(path, image_width(path)) for path in photos]
    oversized = [(path, width) for path, width in oversized if width > MAX_PHOTO_WIDTH]
    if args.dry_run:
        if oversized:
            details = "\n  - ".join(f"{path.name}: {width}px -> {MAX_PHOTO_WIDTH}px" for path, width in oversized)
            message = f"[dry-run] Would resize {len(oversized)} photo(s):\n  - {details}"
        else:
            message = f"[dry-run] No photos exceed {MAX_PHOTO_WIDTH}px wide."
        emit(args, message, {"resized": [], "wouldResize": [path.name for path, _ in oversized]})
        return

    pending: list[tuple[Path, Path]] = []
    try:
        for path, _ in oversized:
            resized = resized_photo_temp(path, MAX_PHOTO_WIDTH)
            pending.append((path, resized))
            try:
                shutil.copystat(path, resized)
            except OSError as exc:
                raise CliError(f"Could not preserve file metadata for '{path.name}': {exc}") from exc
        for original, resized in pending:
            try:
                os.replace(resized, original)
            except OSError as exc:
                raise CliError(f"Could not replace photo '{original.name}': {exc}") from exc
    finally:
        for _, resized in pending:
            resized.unlink(missing_ok=True)
    names = [path.name for path, _ in oversized]
    message = (
        f"Resized {len(names)} photo(s) to at most {MAX_PHOTO_WIDTH}px wide: {', '.join(names)}."
        if names else f"No photos exceed {MAX_PHOTO_WIDTH}px wide."
    )
    emit(args, message, {"resized": names})


def cmd_cleanup_photo_duplicates(args: argparse.Namespace) -> None:
    db_dir, _, _ = load_db(args.db)
    img_dir = db_dir / "images"
    photos = sorted(
        (p for p in img_dir.iterdir() if p.is_file() and p.suffix.lower() == ".jpg"),
        key=lambda p: p.name.lower(),
    ) if img_dir.is_dir() else []
    by_stem = {path.stem.lower(): path for path in photos}
    duplicate_groups: dict[str, list[Path]] = {}
    for path in photos:
        match = PHOTO_DUPLICATE_SUFFIX.fullmatch(path.stem)
        if not match:
            continue
        base_stem = match.group("base").lower()
        if base_stem in by_stem:
            duplicate_groups.setdefault(base_stem, []).append(path)

    removals: set[Path] = set()
    promotions: list[tuple[Path, Path]] = []
    replaced_full_size: set[Path] = set()
    notes: list[str] = []
    for base_stem, duplicates in sorted(duplicate_groups.items()):
        base = by_stem[base_stem]
        base_width = image_width(base)
        duplicate_widths = [(path, image_width(path)) for path in duplicates]
        if base_width <= MAX_PHOTO_WIDTH:
            for path, width in duplicate_widths:
                if width > MAX_PHOTO_WIDTH:
                    removals.add(path)
                    notes.append(f"{path.name} ({width}px) -> remove; keep {base.name} ({base_width}px)")
            continue

        resized_copies = [
            (path, width) for path, width in duplicate_widths if width <= MAX_PHOTO_WIDTH
        ]
        if not resized_copies:
            continue

        keeper, keeper_width = max(resized_copies, key=lambda item: (item[1], item[0].name.lower()))
        promotions.append((keeper, base))
        replaced_full_size.add(base)
        notes.append(f"{keeper.name} ({keeper_width}px) -> keep as {base.name}")
        notes.append(f"{base.name} ({base_width}px) -> replace with resized copy")
        for path, width in duplicate_widths:
            if path != keeper and width > MAX_PHOTO_WIDTH:
                removals.add(path)
                notes.append(f"{path.name} ({width}px) -> remove")

    if args.dry_run:
        message = (
            "[dry-run] Photo duplicate cleanup:\n  - " + "\n  - ".join(notes)
            if notes else "[dry-run] No numbered duplicate JPGs have both a resized copy and a full-size copy."
        )
        emit(
            args,
            message,
            {
                "wouldRemove": sorted(path.name for path in removals),
                "wouldReplace": sorted(path.name for path in replaced_full_size),
                "wouldPromote": [{"from": source.name, "to": target.name} for source, target in promotions],
            },
        )
        return

    for source, target in promotions:
        try:
            os.replace(source, target)
        except OSError as exc:
            raise CliError(f"Could not keep resized photo as '{target.name}': {exc}") from exc
    for path in sorted(removals, key=lambda item: item.name.lower()):
        if path.exists():
            try:
                path.unlink()
            except OSError as exc:
                raise CliError(f"Could not remove full-size duplicate '{path.name}': {exc}") from exc

    removed_names = sorted(path.name for path in removals)
    replaced_names = sorted(path.name for path in replaced_full_size)
    message = (
        "Cleaned up full-size photo duplicates:\n  - " + "\n  - ".join(notes)
        if notes else "[no changes] No numbered duplicate JPGs have both a resized copy and a full-size copy."
    )
    emit(
        args,
        message,
        {
            "removed": removed_names,
            "replaced": replaced_names,
            "promoted": [{"from": source.name, "to": target.name} for source, target in promotions],
        },
    )


def cmd_add_photo(args: argparse.Namespace) -> None:
    db_dir, _, db = load_db(args.db)
    ref = resolve_person(db, args.person)
    src = Path(args.file).expanduser().resolve()
    if not src.is_file():
        raise CliError(f"Source image file '{src}' not found.")
    img_dir = db_dir / "images"
    dest = img_dir / f"{ref.person['id']}.jpg"
    if dest.exists() and not args.overwrite:
        raise CliError(f"Photo '{dest.name}' already exists. Pass --overwrite to replace it.")
    width = image_width(src)
    needs_resize = width > MAX_PHOTO_WIDTH
    if args.dry_run:
        action = f"resize to {MAX_PHOTO_WIDTH}px wide and save" if needs_resize else "copy"
        emit(args, f"[dry-run] Would {action} '{src.name}' -> images/{dest.name}")
        return
    img_dir.mkdir(parents=True, exist_ok=True)
    if needs_resize:
        resized = resized_photo_temp(src, MAX_PHOTO_WIDTH)
        try:
            try:
                shutil.copystat(src, resized)
            except OSError as exc:
                raise CliError(f"Could not preserve file metadata for '{src.name}': {exc}") from exc
            try:
                os.replace(resized, dest)
            except OSError as exc:
                raise CliError(f"Could not save resized photo '{dest.name}': {exc}") from exc
        finally:
            resized.unlink(missing_ok=True)
        note = f" (resized from {width}px to {MAX_PHOTO_WIDTH}px wide)"
    elif src.resolve() != dest.resolve():
        shutil.copy2(src, dest)
        note = ""
    else:
        note = ""
    emit(args, f"Saved photo for '{ref.person.get('name')}' at images/{dest.name}{note}.")


def cmd_rename_id(args: argparse.Namespace) -> None:
    db_dir, data_path, db = load_db(args.db)
    ref = resolve_person(db, args.person)
    old_id = ref.person["id"]
    new_id = slugify_id(args.new_id)
    by_person, _, _ = index_db(db)
    if new_id == old_id:
        emit(args, f"ID is already '{old_id}'.")
        return
    if new_id in by_person:
        raise CliError(f"ID '{new_id}' is already in use.")

    ref.person["id"] = new_id
    for unit in db.get("people", []):
        if unit.get("parent") == old_id:
            unit["parent"] = new_id
        if isinstance(unit.get("spouse"), dict) and unit["spouse"].get("parent") == old_id:
            unit["spouse"]["parent"] = new_id
        if isinstance(unit.get("kids"), list):
            unit["kids"] = [new_id if k == old_id else k for k in unit["kids"]]
    for b in db.get("branches", []):
        if b.get("rootId") == old_id:
            b["rootId"] = new_id
    pp = db.get("primaryParents", {})
    if old_id in pp:
        pp[new_id] = pp.pop(old_id)
    for k, v in list(pp.items()):
        if v == old_id:
            pp[k] = new_id

    img_note = ""
    old_img = db_dir / "images" / f"{old_id}.jpg"
    new_img = db_dir / "images" / f"{new_id}.jpg"
    save_db(db_dir, data_path, db, dry_run=args.dry_run)
    if old_img.is_file() and not new_img.exists():
        if not args.dry_run:
            old_img.rename(new_img)
        img_note = f" Also renamed images/{old_id}.jpg -> images/{new_id}.jpg."

    prefix = "[dry-run] " if args.dry_run else ""
    emit(args, f"{prefix}Renamed ID '{old_id}' -> '{new_id}'.{img_note}", {"oldId": old_id, "newId": new_id})


# ---------------------------------------------------------------------------
# Argument Parser
# ---------------------------------------------------------------------------


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="family_tree_cli.py",
        description="Safe, deterministic CLI for querying and modifying Family Tree data.js.",
    )
    p.add_argument("--db", default=None, help="Path to data directory containing data.js (default: ./db or FAMILY_TREE_DB).")
    p.add_argument("--dry-run", action="store_true", help="Validate and preview change without writing data.js.")
    p.add_argument("--json", action="store_true", help="Output structured JSON.")

    sub = p.add_subparsers(dest="command", required=True)

    # Read / Query / Validate
    sp = sub.add_parser("find", help="Search people by name, nickname, or id.")
    sp.add_argument("query")
    sp.set_defaults(func=cmd_find)

    sp = sub.add_parser("show", help="Show full details for one person.")
    sp.add_argument("person")
    sp.set_defaults(func=cmd_show)

    sp = sub.add_parser("kids", help="List a parent's children in birth order.")
    sp.add_argument("parent")
    sp.set_defaults(func=cmd_kids)

    sp = sub.add_parser("siblings", help="List a person's siblings in birth order.")
    sp.add_argument("person")
    sp.set_defaults(func=cmd_siblings)

    sp = sub.add_parser("path", help="Find shortest relationship path between two people.")
    sp.add_argument("origin")
    sp.add_argument("target")
    sp.set_defaults(func=cmd_path)

    sp = sub.add_parser("branches", help="List all branches and root IDs.")
    sp.set_defaults(func=cmd_branches)

    sp = sub.add_parser("stats", help="Show database summary statistics.")
    sp.set_defaults(func=cmd_stats)

    sp = sub.add_parser("validate", help="Validate database integrity.")
    sp.set_defaults(func=cmd_validate)

    sp = sub.add_parser("backups", help="List automatic backups.")
    sp.set_defaults(func=cmd_backups)

    sp = sub.add_parser("restore", help="Restore the latest (or specified) backup.")
    sp.add_argument("--backup", default=None)
    sp.set_defaults(func=cmd_restore)

    # Add relatives
    sp = sub.add_parser("add-child", help="Add one child (son or daughter) to a parent.")
    sp.add_argument("--parent", required=True)
    sp.add_argument("--name", required=True)
    sp.add_argument("--gender", required=True, help="male/boy/son or female/girl/daughter.")
    sp.add_argument("--nickname", default=None)
    sp.add_argument("--life", default=None)
    sp.add_argument("--late", action="store_true")
    sp.add_argument("--position", default="end", help="end, start, before:<id>, after:<id>, or index.")
    sp.add_argument("--spouse-name", default=None)
    sp.set_defaults(func=cmd_add_child)

    sp = sub.add_parser("add-children", help="Add multiple children at once (auto-infers opposite gender for unlisted).")
    sp.add_argument("--parent", required=True)
    sp.add_argument("--names", required=True, help="Comma or space-separated names, e.g. 'Q,P,S'.")
    sp.add_argument("--boys", default=None, help="Subset of names that are male (unlisted default to female).")
    sp.add_argument("--girls", default=None, help="Subset of names that are female (unlisted default to male).")
    sp.add_argument("--default-gender", default=None, help="Explicit fallback gender for unlisted names.")
    sp.set_defaults(func=cmd_add_children)

    sp = sub.add_parser("add-spouse", help="Add a spouse (husband or wife) to an unmarried person.")
    sp.add_argument("--person", required=True)
    sp.add_argument("--name", required=True)
    sp.add_argument("--gender", default=None)
    sp.add_argument("--nickname", default=None)
    sp.add_argument("--life", default=None)
    sp.add_argument("--late", action="store_true")
    sp.set_defaults(func=cmd_add_spouse)

    sp = sub.add_parser("add-parent", help="Add or fill in a person's parent (father/mother).")
    sp.add_argument("--person", required=True)
    sp.add_argument("--name", required=True)
    sp.add_argument("--role", default="parent", help="father, mother, or parent.")
    sp.add_argument("--gender", default=None)
    sp.add_argument("--nickname", default=None)
    sp.add_argument("--life", default=None)
    sp.add_argument("--late", action="store_true")
    sp.set_defaults(func=cmd_add_parent)

    sp = sub.add_parser("add-inlaw", help="Add mother-in-law, father-in-law, brother-in-law, sister-in-law, son-in-law, or daughter-in-law.")
    sp.add_argument("--person", required=True)
    sp.add_argument("--relation", required=True)
    sp.add_argument("--name", required=True)
    sp.add_argument("--nickname", default=None)
    sp.add_argument("--life", default=None)
    sp.add_argument("--late", action="store_true")
    sp.set_defaults(func=cmd_add_inlaw)

    sp = sub.add_parser("add-sibling", help="Add a sibling (creates virtual unnamed parents if none exist).")
    sp.add_argument("--person", required=True)
    sp.add_argument("--name", required=True)
    sp.add_argument("--gender", required=True, help="male/brother or female/sister.")
    sp.add_argument("--nickname", default=None)
    sp.add_argument("--life", default=None)
    sp.add_argument("--late", action="store_true")
    sp.add_argument("--elder", action="store_true", help="Place immediately before --person.")
    sp.add_argument("--younger", action="store_true", help="Place immediately after --person.")
    sp.add_argument("--position", default="end")
    sp.add_argument("--spouse-name", default=None)
    sp.set_defaults(func=cmd_add_sibling)

    sp = sub.add_parser("add-aunt-uncle", help="Add an aunt or uncle (creates virtual unnamed parents/grandparents if needed).")
    sp.add_argument("--person", required=True)
    sp.add_argument("--name", required=True)
    sp.add_argument("--gender", required=True, help="female/aunt or male/uncle.")
    sp.add_argument("--side", default="", help="Optional: paternal or maternal.")
    sp.add_argument("--nickname", default=None)
    sp.add_argument("--life", default=None)
    sp.add_argument("--late", action="store_true")
    sp.set_defaults(func=cmd_add_aunt_uncle)

    sp = sub.add_parser("add-root", help="Add a standalone root ancestor / new branch.")
    sp.add_argument("--name", required=True)
    sp.add_argument("--gender", default="Male")
    sp.add_argument("--branch-label", default=None)
    sp.add_argument("--nickname", default=None)
    sp.add_argument("--life", default=None)
    sp.add_argument("--late", action="store_true")
    sp.add_argument("--spouse-name", default=None)
    sp.set_defaults(func=cmd_add_root)

    # Update / Deceased / Move / Remove
    sp = sub.add_parser("update", help="Update a person's fields.")
    sp.add_argument("person")
    sp.add_argument("--name", default=None)
    sp.add_argument("--surname", default=None, help="Set or replace last name only.")
    sp.add_argument("--nickname", default=None)
    sp.add_argument("--clear-nickname", action="store_true")
    sp.add_argument("--life", default=None)
    sp.add_argument("--clear-life", action="store_true")
    sp.add_argument("--gender", default=None)
    sp.add_argument("--late", default=None, help="true or false.")
    sp.set_defaults(func=cmd_update)

    sp = sub.add_parser("mark-deceased", help="Mark a person as deceased with year, date, relative date, or age.")
    sp.add_argument("person")
    sp.add_argument("--year", default=None, help="4-digit year, e.g. 2021.")
    sp.add_argument("--date", default=None, help="ISO date YYYY-MM-DD.")
    sp.add_argument("--relative", default=None, help="today, yesterday, '2 days ago', 'last year', etc.")
    sp.add_argument("--age", type=int, default=None, help="Age at death, e.g. 78 -> Expired.78yo.")
    sp.add_argument("--note", default=None, help="Custom note.")
    sp.set_defaults(func=cmd_mark_deceased)

    sp = sub.add_parser("set-kids-order", help="Set exact birth order of a parent's children.")
    sp.add_argument("--parent", required=True)
    sp.add_argument("--order", required=True, help="Ordered list, e.g. 'R,B,H,K' or 'R -> B -> H -> K'.")
    sp.add_argument("--strict", action="store_true", help="Error if any existing child is omitted.")
    sp.set_defaults(func=cmd_set_kids_order)

    sp = sub.add_parser("place-kid", help="Move one sibling relative to another or to an exact position.")
    sp.add_argument("--person", default=None)
    sp.add_argument("--elder", default=None, help="Alias for --person (use with --younger).")
    sp.add_argument("--younger", default=None, help="Alias for --before (use with --elder).")
    sp.add_argument("--before", default=None)
    sp.add_argument("--after", default=None)
    sp.add_argument("--first", action="store_true")
    sp.add_argument("--last", action="store_true")
    sp.add_argument("--index", type=int, default=None)
    sp.set_defaults(func=cmd_place_kid)

    sp = sub.add_parser("swap-kids", help="Swap the positions of two siblings.")
    sp.add_argument("--a", required=True)
    sp.add_argument("--b", required=True)
    sp.set_defaults(func=cmd_swap_kids)

    sp = sub.add_parser("reverse-kids", help="Reverse the birth order of a parent's children.")
    sp.add_argument("--parent", required=True)
    sp.set_defaults(func=cmd_reverse_kids)

    sp = sub.add_parser("rename-branch", help="Rename a branch label.")
    sp.add_argument("--branch", required=True)
    sp.add_argument("--label", required=True)
    sp.set_defaults(func=cmd_rename_branch)

    sp = sub.add_parser("set-primary-parent", help="Choose which parent anchors a couple in the tree layout.")
    sp.add_argument("--person", required=True)
    sp.add_argument("--parent", required=True)
    sp.set_defaults(func=cmd_set_primary_parent)

    sp = sub.add_parser("set-parents", help="Move a person to a different parent unit.")
    sp.add_argument("--person", required=True)
    sp.add_argument("--parent", required=True)
    sp.add_argument("--primary", action="store_true")
    sp.set_defaults(func=cmd_set_parents)

    sp = sub.add_parser("remove", help="Safely remove a person from the tree.")
    sp.add_argument("person")
    sp.add_argument("--force", action="store_true")
    sp.set_defaults(func=cmd_remove)

    sp = sub.add_parser("repair", help="Repair asymmetric/dangling links and add missing branch entries.")
    sp.set_defaults(func=cmd_repair)

    # Photos & IDs
    sp = sub.add_parser("check-photos", help="Report missing and orphaned JPG files in images/.")
    sp.set_defaults(func=cmd_check_photos)

    sp = sub.add_parser("resize-photos", help="Resize JPG photos wider than 480px in images/.")
    sp.set_defaults(func=cmd_resize_photos)

    sp = sub.add_parser(
        "cleanup-photo-duplicates",
        help="Remove numbered full-size JPG duplicates when a <=480px copy exists.",
    )
    sp.set_defaults(func=cmd_cleanup_photo_duplicates)

    sp = sub.add_parser("add-photo", help="Add a JPG image, resizing it if wider than 480px.")
    sp.add_argument("--person", required=True)
    sp.add_argument("--file", required=True)
    sp.add_argument("--overwrite", action="store_true")
    sp.set_defaults(func=cmd_add_photo)

    sp = sub.add_parser("rename-id", help="Rename a person's ID everywhere (and rename their JPG if present).")
    sp.add_argument("--person", required=True)
    sp.add_argument("--new-id", required=True)
    sp.set_defaults(func=cmd_rename_id)

    return p


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        args.func(args)
        return 0
    except CliError as exc:
        if args.json:
            payload: dict[str, Any] = {"ok": False, "error": str(exc)}
            payload.update(exc.details)
            print(json.dumps(payload, indent=2, ensure_ascii=False))
        else:
            print(f"Error: {exc}", file=sys.stderr)
        return exc.exit_code


if __name__ == "__main__":
    raise SystemExit(main())
