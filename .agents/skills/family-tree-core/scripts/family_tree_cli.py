#!/usr/bin/env python3
"""Deterministic CLI helper for Family Tree v2 individual-graph data.js.

Reuses schema parsing, validation, formatting, atomic writes, and JPEG resizing
directly from the repository's server.py so there is zero schema drift.

Never hand-edit data.js. Run via:
  .venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py [global flags] <command> [args]

Global flags (must appear BEFORE the subcommand):
  --db <path>     Data folder containing data.js (or <path>/db/data.js).
                  Defaults to FAMILY_TREE_DB env var, then ./db.
  --dry-run       Validate and print exact preview without writing data.js or images.
  --json          Emit structured JSON output instead of plain text.
"""

from __future__ import annotations

import argparse
import collections
import datetime as dt
import json
import os
import random
import re
import shutil
import string
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

# Locate repository root (4 levels up: scripts -> family-tree-core -> skills -> .agents -> repo)
APP_ROOT = Path(__file__).resolve().parents[4]
if str(APP_ROOT) not in sys.path:
    sys.path.insert(0, str(APP_ROOT))

from server import (  # noqa: E402
    MAX_IMAGE_WIDTH,
    SAFE_ID_RE,
    atomic_write_bytes,
    ensure_jpeg_max_width,
    format_data_js,
    parse_data_js,
    validate_v2_db,
)

MAX_BACKUPS = 50
MAX_STATUS_LEN = 10
PHOTO_DUPLICATE_SUFFIX = re.compile(r"^(?P<base>.+?)(?: \((?P<paren>\d+)\)| (?P<spaced>\d+))$")
ANONYMOUS_TOKENS = {"", "unknown", "unnamed", "?", "tbd", "n/a", "na", "none"}


# ---------------------------------------------------------------------------
# Errors & Output
# ---------------------------------------------------------------------------


class CliError(Exception):
    """User-facing CLI error with optional exit code and JSON metadata."""

    def __init__(self, message: str, exit_code: int = 1, details: dict[str, Any] | None = None):
        super().__init__(message)
        self.exit_code = exit_code
        self.details = details or {}


def emit(args: argparse.Namespace, text: str, data: dict[str, Any] | None = None) -> None:
    if args.json:
        payload: dict[str, Any] = {"ok": True}
        if data:
            payload.update(data)
        payload.setdefault("message", text)
        print(json.dumps(payload, indent=2, ensure_ascii=False))
    else:
        print(text)


# ---------------------------------------------------------------------------
# Database Resolution, Load, Backup & Save
# ---------------------------------------------------------------------------


def resolve_db_dir(explicit: str | None) -> tuple[Path, Path]:
    candidates: list[Path] = []
    if explicit:
        raw = Path(explicit).expanduser()
        candidates.extend([raw, raw / "db"])
    else:
        env_db = os.environ.get("FAMILY_TREE_DB")
        if env_db:
            raw = Path(env_db).expanduser()
            candidates.extend([raw, raw / "db"])
        candidates.append(APP_ROOT / "db")

    seen: set[str] = set()
    for cand in candidates:
        key = str(cand)
        if key in seen:
            continue
        seen.add(key)
        data_file = cand / "data.js"
        if data_file.is_file():
            return cand.resolve(), data_file.resolve()

    raise CliError(
        "Could not locate data.js. Pass --db <folder> (e.g. --db docs/demo/db) "
        "or set FAMILY_TREE_DB."
    )


def load_db(explicit_db: str | None) -> tuple[Path, Path, dict[str, Any]]:
    db_dir, data_file = resolve_db_dir(explicit_db)
    try:
        db = parse_data_js(data_file)
    except Exception as exc:
        raise CliError(
            f"Could not parse '{data_file}': {exc}. "
            "If this is a legacy v1 data.js, run: "
            f".venv/bin/python scripts/migrate_v2.py \"{data_file}\""
        ) from exc

    if db.get("version") != 2 or not isinstance(db.get("people"), dict):
        raise CliError(
            f"'{data_file}' is not a Family Tree v2 database (version={db.get('version')!r}). "
            f"Run: .venv/bin/python scripts/migrate_v2.py \"{data_file}\""
        )

    db.setdefault("imageDir", "db/images")
    db.setdefault("useImages", True)
    db.setdefault("branches", [])
    db.setdefault("marriages", {})
    db.setdefault("husbandWifeOrder", {})
    db.setdefault("wifeMarriageOrder", {})
    db.setdefault("daughterStatus", {})
    return db_dir, data_file, db


def create_backup(db_dir: Path, data_file: Path) -> Path:
    backups_dir = db_dir / "backups"
    backups_dir.mkdir(parents=True, exist_ok=True)
    stamp = dt.datetime.now().strftime("%Y%m%d-%H%M%S-%f")
    target = backups_dir / f"data-{stamp}.js"
    shutil.copy2(data_file, target)

    all_backups = sorted(backups_dir.glob("data-*.js"))
    if len(all_backups) > MAX_BACKUPS:
        for old in all_backups[: len(all_backups) - MAX_BACKUPS]:
            old.unlink(missing_ok=True)
    return target


def save_db(
    db_dir: Path,
    data_file: Path,
    db: dict[str, Any],
    dry_run: bool = False,
) -> Path | None:
    errors = validate_v2_db(db)
    if errors:
        raise CliError(
            "Validation failed; refusing to save:\n  - " + "\n  - ".join(errors),
            details={"errors": errors},
        )
    if dry_run:
        return None
    backup_path = create_backup(db_dir, data_file)
    payload = format_data_js(db).encode("utf-8")
    atomic_write_bytes(data_file, payload)
    return backup_path


# ---------------------------------------------------------------------------
# Helpers: Normalization, IDs, Formatting, Graph Traversal
# ---------------------------------------------------------------------------


def clean_name_input(raw: str | None) -> str:
    s = str(raw or "").strip()
    if s.lower() in ANONYMOUS_TOKENS:
        return ""
    return s


def is_anonymous(person: dict[str, Any] | None) -> bool:
    if not person:
        return True
    name = str(person.get("name") or "").strip()
    nick = str(person.get("nickname") or "").strip()
    return (not name or name.lower() in ANONYMOUS_TOKENS) and not nick


def display_name(person: dict[str, Any] | None, pid: str = "") -> str:
    if not person:
        return pid or "(missing)"
    name = str(person.get("name") or "").strip()
    nick = str(person.get("nickname") or "").strip()
    if name:
        return f"{name} ({nick})" if nick else name
    if nick:
        return f"({nick})"
    return f"Unnamed [{pid or person.get('id', '?')}]"


def short_name(person: dict[str, Any] | None, pid: str = "") -> str:
    if not person:
        return pid or "?"
    name = str(person.get("name") or "").strip()
    if name:
        return name
    nick = str(person.get("nickname") or "").strip()
    if nick:
        return nick
    return f"Unnamed[{pid or person.get('id', '?')}]"


def parse_gender(raw: str | None, default: str | None = None) -> str:
    if raw is None or not str(raw).strip():
        if default is not None:
            return default
        raise CliError("Gender is required. Pass --gender male (or M) or --gender female (or F).")
    s = str(raw).strip().lower()
    if s in {"m", "male", "man", "boy", "son", "father", "husband", "brother", "uncle", "grandfather"}:
        return "M"
    if s in {"f", "female", "woman", "girl", "daughter", "mother", "wife", "sister", "aunt", "grandmother"}:
        return "F"
    raise CliError(f"Invalid gender '{raw}'. Use male/M or female/F.")


def opposite_gender(g: str) -> str:
    return "F" if g == "M" else "M"


def parse_bool(raw: str) -> bool:
    s = str(raw).strip().lower()
    if s in {"1", "true", "yes", "y", "on"}:
        return True
    if s in {"0", "false", "no", "n", "off"}:
        return False
    raise CliError(f"Invalid boolean '{raw}'. Use true or false.")


def slugify(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", str(text or "").lower())[:24]


def random_token(length: int = 5) -> str:
    chars = string.ascii_lowercase + string.digits
    return "".join(random.choice(chars) for _ in range(length))


def generate_person_id(db: dict[str, Any], name_hint: str = "") -> str:
    people = db["people"]
    base = slugify(name_hint) or "anon"
    candidate = base if (name_hint and base not in people and SAFE_ID_RE.match(base)) else f"{base}_{random_token(5)}"
    while candidate in people or not SAFE_ID_RE.match(candidate):
        candidate = f"{base}_{random_token(6)}"
    return candidate


def generate_marriage_id(db: dict[str, Any], hid: str, wid: str) -> str:
    marriages = db["marriages"]
    base = f"m_{slugify(hid)[:14] or 'h'}_{slugify(wid)[:14] or 'w'}"
    if base not in marriages:
        return base
    idx = 2
    while f"{base}_{idx}" in marriages:
        idx += 1
    return f"{base}_{idx}"


def suggest_branch_label(name: str) -> str:
    parts = [p for p in str(name or "").strip().split() if p]
    if len(parts) >= 2:
        return f"{parts[-1]} Branch"
    return "Unknown Branch" if not parts else "New Branch"


def parse_death_fields(life_raw: str | None, late_flag: bool) -> tuple[bool, str, str]:
    """Parse legacy --life strings like 'Expired.2021, Retired' into v2 fields."""
    deceased = bool(late_flag)
    death_year = ""
    note_parts: list[str] = []
    if life_raw:
        text = str(life_raw).strip()
        exp = re.search(r"Expired\.([A-Za-z0-9_-]+)", text, flags=re.IGNORECASE)
        if exp:
            deceased = True
            death_year = exp.group(1)
            text = re.sub(r"Expired\.[A-Za-z0-9_-]+", "", text, flags=re.IGNORECASE).strip(" ,;")
        elif re.search(r"\bExpired\b", text, flags=re.IGNORECASE):
            deceased = True
            text = re.sub(r"\bExpired\b", "", text, flags=re.IGNORECASE).strip(" ,;")
        for part in [p.strip() for p in text.split(",")]:
            if part and part.lower() != "married":
                note_parts.append(part)
    return deceased, death_year, ", ".join(note_parts)


def make_person(
    pid: str,
    name: str,
    gender: str,
    nickname: str = "",
    birth_year: str = "",
    death_year: str = "",
    deceased: bool = False,
    note: str = "",
) -> dict[str, Any]:
    return {
        "id": pid,
        "name": clean_name_input(name),
        "nickname": str(nickname or "").strip(),
        "gender": gender,
        "birthYear": str(birth_year or "").strip(),
        "deathYear": str(death_year or "").strip(),
        "deceased": bool(deceased),
        "note": str(note or "").strip(),
    }


def apply_life_args(args: argparse.Namespace) -> tuple[bool, str, str]:
    deceased = bool(getattr(args, "deceased", False) or getattr(args, "late", False))
    death_year = str(getattr(args, "death_year", "") or "").strip()
    note = str(getattr(args, "note", "") or "").strip()
    life_raw = getattr(args, "life", None)
    if life_raw:
        d2, dy2, n2 = parse_death_fields(life_raw, deceased)
        deceased = deceased or d2
        if not death_year:
            death_year = dy2
        if not note:
            note = n2
        elif n2:
            note = f"{note}, {n2}"
    if death_year:
        deceased = True
    return deceased, death_year, note


def resolve_relative_date(expr: str) -> str:
    s = re.sub(r"\s+", " ", str(expr or "").strip().lower())
    today = dt.date.today()
    if s in {"today", "now"}:
        return today.isoformat()
    if s == "yesterday":
        return (today - dt.timedelta(days=1)).isoformat()
    if s == "day before yesterday":
        return (today - dt.timedelta(days=2)).isoformat()
    m = re.fullmatch(r"(\d+)\s+days?\s+ago", s)
    if m:
        return (today - dt.timedelta(days=int(m.group(1)))).isoformat()
    m = re.fullmatch(r"(\d+)\s+weeks?\s+ago", s)
    if m:
        return (today - dt.timedelta(weeks=int(m.group(1)))).isoformat()
    if s == "last year":
        return str(today.year - 1)
    if s == "last month":
        y, mo = today.year, today.month - 1
        if mo == 0:
            y -= 1
            mo = 12
        return f"{y:04d}-{mo:02d}"
    raise CliError(
        f"Unsupported --relative value '{expr}'. Use: today, yesterday, "
        "day before yesterday, 'N days ago', 'N weeks ago', 'last month', or 'last year'."
    )


def get_parent_marriage_id(db: dict[str, Any], pid: str) -> str | None:
    for mid, m in db["marriages"].items():
        if pid in m.get("children", []):
            return mid
    return None


def get_ordered_marriages(db: dict[str, Any], pid: str) -> list[str]:
    p = db["people"].get(pid)
    if not p:
        return []
    marriages = db["marriages"]
    if p["gender"] == "M":
        listed = list(db["husbandWifeOrder"].get(pid, []))
        key = "husbandId"
    else:
        listed = list(db["wifeMarriageOrder"].get(pid, []))
        key = "wifeId"
    seen: set[str] = set()
    out: list[str] = []
    for mid in listed:
        m = marriages.get(mid)
        if m and m.get(key) == pid and mid not in seen:
            out.append(mid)
            seen.add(mid)
    for mid, m in marriages.items():
        if m.get(key) == pid and mid not in seen:
            out.append(mid)
            seen.add(mid)
    return out


def get_spouses(db: dict[str, Any], pid: str) -> list[tuple[str, str]]:
    """Return list of (marriage_id, spouse_id) in marriage order."""
    p = db["people"].get(pid)
    if not p:
        return []
    out: list[tuple[str, str]] = []
    for mid in get_ordered_marriages(db, pid):
        m = db["marriages"][mid]
        sid = m["wifeId"] if p["gender"] == "M" else m["husbandId"]
        out.append((mid, sid))
    return out


def ensure_marriage_order_entry(db: dict[str, Any], hid: str, wid: str, mid: str) -> None:
    hl = db["husbandWifeOrder"].setdefault(hid, [])
    if mid not in hl:
        hl.append(mid)
    wl = db["wifeMarriageOrder"].setdefault(wid, [])
    if mid not in wl:
        wl.append(mid)


def create_marriage(
    db: dict[str, Any],
    pid_a: str,
    pid_b: str,
    year: str = "",
    placeholder_status: str = "",
) -> str:
    pa = db["people"][pid_a]
    pb = db["people"][pid_b]
    if pa["gender"] == pb["gender"]:
        raise CliError(
            f"Cannot create marriage between two people with the same gender "
            f"('{pid_a}' and '{pid_b}', both {pa['gender']})."
        )
    hid, wid = (pid_a, pid_b) if pa["gender"] == "M" else (pid_b, pid_a)
    for mid, m in db["marriages"].items():
        if m["husbandId"] == hid and m["wifeId"] == wid:
            return mid
    mid = generate_marriage_id(db, hid, wid)
    db["marriages"][mid] = {
        "id": mid,
        "husbandId": hid,
        "wifeId": wid,
        "year": str(year or "").strip(),
        "children": [],
        "placeholderStatus": str(placeholder_status or "").strip()[:MAX_STATUS_LEN],
    }
    ensure_marriage_order_entry(db, hid, wid, mid)
    return mid


def ensure_parent_marriage(
    db: dict[str, Any],
    parent_id: str,
    explicit_marriage_id: str | None = None,
    spouse_name: str = "",
) -> tuple[str, str | None]:
    """Return (marriage_id, created_anon_spouse_id_or_None) for adding children."""
    marriages = db["marriages"]
    parent = db["people"][parent_id]
    if explicit_marriage_id:
        if explicit_marriage_id not in marriages:
            raise CliError(f"Marriage '{explicit_marriage_id}' not found.")
        m = marriages[explicit_marriage_id]
        if parent_id not in (m["husbandId"], m["wifeId"]):
            raise CliError(
                f"Person '{parent_id}' is not a partner in marriage '{explicit_marriage_id}'."
            )
        return explicit_marriage_id, None

    mids = get_ordered_marriages(db, parent_id)
    if len(mids) == 1:
        return mids[0], None
    if len(mids) > 1:
        # If only one marriage already matches a supplied spouse name, pick it
        if spouse_name:
            target = spouse_name.strip().lower()
            for mid in mids:
                m = marriages[mid]
                sid = m["wifeId"] if parent["gender"] == "M" else m["husbandId"]
                sp = db["people"].get(sid, {})
                if sp.get("name", "").lower() == target or sid.lower() == target:
                    return mid, None
        options = []
        for mid in mids:
            m = marriages[mid]
            sid = m["wifeId"] if parent["gender"] == "M" else m["husbandId"]
            sp = db["people"].get(sid)
            options.append(f"  - --marriage {mid}  (spouse: {display_name(sp, sid)}, children: {len(m['children'])})")
        raise CliError(
            f"'{display_name(parent, parent_id)}' has {len(mids)} marriages. "
            "Re-run with --marriage <id>:\n" + "\n".join(options),
            exit_code=2,
            details={"marriages": mids},
        )

    # Zero marriages: v2 invariant requires a spouse record to hold children
    sg = opposite_gender(parent["gender"])
    sid = generate_person_id(db, spouse_name or f"anon_spouse_{parent_id}")
    db["people"][sid] = make_person(sid, spouse_name, sg)
    mid = create_marriage(db, parent_id, sid)
    return mid, (sid if not clean_name_input(spouse_name) else None)


def ensure_branch_for_root(db: dict[str, Any], root_id: str, label: str | None = None) -> dict[str, Any]:
    for br in db["branches"]:
        if br.get("rootId") == root_id:
            return br
    person = db["people"][root_id]
    lbl = (label or "").strip() or suggest_branch_label(person.get("name", ""))
    br = {
        "id": f"b_{root_id}",
        "rootId": root_id,
        "label": lbl,
        "pinnedGen": None,
    }
    db["branches"].append(br)
    return br


def replace_branch_root(db: dict[str, Any], old_root_id: str, new_root_id: str, label: str | None = None) -> None:
    """If old_root_id headed a branch and gains parents, transfer/remove that branch entry."""
    for br in db["branches"]:
        if br.get("rootId") == old_root_id:
            br["rootId"] = new_root_id
            br["id"] = f"b_{new_root_id}"
            if label:
                br["label"] = label
            return


def remove_branch_if_root(db: dict[str, Any], pid: str) -> None:
    db["branches"] = [br for br in db["branches"] if br.get("rootId") != pid]


def insert_child(
    db: dict[str, Any],
    marriage_id: str,
    child_id: str,
    position: str = "end",
) -> None:
    kids = db["marriages"][marriage_id].setdefault("children", [])
    if child_id in kids:
        kids.remove(child_id)
    pos = (position or "end").strip()
    if pos == "start":
        kids.insert(0, child_id)
    elif pos == "end":
        kids.append(child_id)
    elif pos.startswith("before:"):
        target = pos.split(":", 1)[1].strip()
        if target in kids:
            kids.insert(kids.index(target), child_id)
        else:
            kids.append(child_id)
    elif pos.startswith("after:"):
        target = pos.split(":", 1)[1].strip()
        if target in kids:
            kids.insert(kids.index(target) + 1, child_id)
        else:
            kids.append(child_id)
    else:
        raise CliError(f"Invalid --position '{pos}'. Use start, end, before:<id>, or after:<id>.")


def ensure_virtual_parents_for(db: dict[str, Any], person_id: str) -> str:
    """Guarantee person_id belongs to a parent marriage; create virtual unnamed parents if missing."""
    existing = get_parent_marriage_id(db, person_id)
    if existing:
        return existing
    person = db["people"][person_id]
    fid = generate_person_id(db, f"unknown_father_{person_id}")
    mid_person = generate_person_id(db, f"unknown_mother_{person_id}")
    db["people"][fid] = make_person(fid, "", "M")
    db["people"][mid_person] = make_person(mid_person, "", "F")
    pm_id = create_marriage(db, fid, mid_person)
    db["marriages"][pm_id]["children"].append(person_id)

    # Preserve branch placement: if person_id was a branch head, move the branch root to the new father
    had_branch = any(br.get("rootId") == person_id for br in db["branches"])
    if had_branch:
        replace_branch_root(db, person_id, fid)
    elif person["gender"] == "M" or not get_ordered_marriages(db, person_id):
        # Create a new "Unknown Branch" for this new unnamed root pair
        ensure_branch_for_root(db, fid, "Unknown Branch")
    return pm_id


def describe_person_line(db: dict[str, Any], pid: str) -> str:
    p = db["people"][pid]
    g = p["gender"]
    status = ""
    if p.get("deceased"):
        dy = p.get("deathYear")
        status = f", deceased {dy}" if dy else ", deceased"
    spouses = [short_name(db["people"].get(sid), sid) for _, sid in get_spouses(db, pid)]
    sp_txt = f" | spouse: {', '.join(spouses)}" if spouses else ""
    pm_id = get_parent_marriage_id(db, pid)
    par_txt = ""
    if pm_id:
        pm = db["marriages"][pm_id]
        fn = short_name(db["people"].get(pm["husbandId"]), pm["husbandId"])
        mn = short_name(db["people"].get(pm["wifeId"]), pm["wifeId"])
        par_txt = f" | parents: {fn} & {mn}"
    return f"id={pid} | {display_name(p, pid)} [{g}{status}]{sp_txt}{par_txt}"


def find_matches(db: dict[str, Any], query: str) -> list[str]:
    q = str(query or "").strip()
    if not q:
        return []
    people = db["people"]
    if q in people:
        return [q]
    ql = q.lower()
    exact_id = [pid for pid in people if pid.lower() == ql]
    if exact_id:
        return exact_id
    exact_name = [pid for pid, p in people.items() if (p.get("name") or "").strip().lower() == ql]
    if exact_name:
        return exact_name
    exact_nick = [pid for pid, p in people.items() if (p.get("nickname") or "").strip().lower() == ql]
    if exact_nick:
        return exact_nick
    # Word / prefix / substring fallback
    partial = []
    for pid, p in people.items():
        hay = " ".join([pid, p.get("name") or "", p.get("nickname") or ""]).lower()
        if ql in hay:
            partial.append(pid)
    return sorted(partial)


def resolve_person(db: dict[str, Any], query: str, label: str = "person") -> str:
    matches = find_matches(db, query)
    if not matches:
        raise CliError(f"No {label} found matching '{query}'. Try `find` to search.")
    if len(matches) > 1:
        lines = [f"  - {describe_person_line(db, pid)}" for pid in matches]
        raise CliError(
            f"Ambiguous {label} '{query}' ({len(matches)} matches). Re-run with the exact id=...:\n"
            + "\n".join(lines),
            exit_code=2,
            details={"candidates": matches},
        )
    return matches[0]


def format_kids_sequence(db: dict[str, Any], kids: list[str]) -> str:
    if not kids:
        return "(none)"
    return " -> ".join(f"{short_name(db['people'].get(cid), cid)} ({cid})" for cid in kids)


def parse_ordered_tokens(raw: str) -> list[str]:
    text = str(raw or "").strip()
    if not text:
        return []
    if "," in text:
        parts = text.split(",")
    elif "->" in text:
        parts = text.split("->")
    elif "→" in text:
        parts = text.split("→")
    else:
        parts = text.split()
    return [p.strip() for p in parts if p.strip()]


def resolve_child_token(db: dict[str, Any], kids: list[str], token: str) -> str:
    tl = token.strip().lower()
    for cid in kids:
        if cid.lower() == tl:
            return cid
    exact_name = [cid for cid in kids if (db["people"][cid].get("name") or "").strip().lower() == tl]
    if len(exact_name) == 1:
        return exact_name[0]
    if len(exact_name) > 1:
        raise CliError(f"Ambiguous child '{token}': {', '.join(exact_name)}.", exit_code=2)
    exact_nick = [cid for cid in kids if (db["people"][cid].get("nickname") or "").strip().lower() == tl]
    if len(exact_nick) == 1:
        return exact_nick[0]
    sub = [
        cid for cid in kids
        if tl in (db["people"][cid].get("name") or "").lower()
        or tl in (db["people"][cid].get("nickname") or "").lower()
        or tl in cid.lower()
    ]
    if len(sub) == 1:
        return sub[0]
    if len(sub) > 1:
        raise CliError(f"Ambiguous child '{token}': {', '.join(sub)}.", exit_code=2)
    raise CliError(f"Child '{token}' is not in this parent's children list: {format_kids_sequence(db, kids)}")


def resolve_branch(db: dict[str, Any], query: str) -> dict[str, Any]:
    ql = str(query or "").strip().lower()
    for br in db["branches"]:
        if (br.get("id") or "").lower() == ql or (br.get("rootId") or "").lower() == ql:
            return br
    for br in db["branches"]:
        if (br.get("label") or "").lower() == ql:
            return br
    partial = [
        br for br in db["branches"]
        if ql in (br.get("id") or "").lower()
        or ql in (br.get("rootId") or "").lower()
        or ql in (br.get("label") or "").lower()
    ]
    if len(partial) == 1:
        return partial[0]
    if len(partial) > 1:
        raise CliError(
            "Ambiguous branch. Matches: " + ", ".join(f"{b['id']} ({b['label']})" for b in partial),
            exit_code=2,
        )
    raise CliError(f"No branch found matching '{query}'. Run `branches` to list them.")


def find_shortest_path(db: dict[str, Any], origin: str, target: str) -> list[tuple[str, str]]:
    """BFS returning list of (person_id, edge_label_into_person). Origin has label 'ORIGIN'."""
    if origin == target:
        return [(origin, "ORIGIN")]

    adj: dict[str, list[tuple[str, str]]] = collections.defaultdict(list)
    people = db["people"]
    for mid, m in db["marriages"].items():
        hid, wid = m["husbandId"], m["wifeId"]
        adj[hid].append((wid, "WIFE"))
        adj[wid].append((hid, "HUSBAND"))
        for cid in m.get("children", []):
            cg = people[cid]["gender"]
            adj[hid].append((cid, "SON" if cg == "M" else "DAUGHTER"))
            adj[wid].append((cid, "SON" if cg == "M" else "DAUGHTER"))
            adj[cid].append((hid, "FATHER"))
            adj[cid].append((wid, "MOTHER"))

    q: collections.deque[str] = collections.deque([origin])
    prev: dict[str, tuple[str | None, str]] = {origin: (None, "ORIGIN")}
    while q:
        cur = q.popleft()
        if cur == target:
            break
        for nxt, rel in adj.get(cur, ()):
            if nxt not in prev:
                prev[nxt] = (cur, rel)
                q.append(nxt)
    if target not in prev:
        return []
    path: list[tuple[str, str]] = []
    node: str | None = target
    while node is not None:
        parent, rel = prev[node]
        path.append((node, rel))
        node = parent
    path.reverse()
    return path


def image_width(path: Path) -> int:
    try:
        out = subprocess.check_output(
            ["sips", "-g", "pixelWidth", str(path)],
            stderr=subprocess.DEVNULL,
            text=True,
        )
    except Exception as exc:
        raise CliError(f"Could not read width of '{path.name}' via sips: {exc}") from exc
    for line in out.splitlines():
        if "pixelWidth:" in line:
            try:
                return int(line.split(":", 1)[1].strip())
            except ValueError:
                pass
    raise CliError(f"Could not parse pixelWidth for '{path.name}'.")


def resized_photo_temp(source: Path, max_width: int) -> Path:
    fd, tmp_name = tempfile.mkstemp(prefix=".resize-", suffix=".jpg", dir=str(source.parent))
    os.close(fd)
    tmp_path = Path(tmp_name)
    try:
        shutil.copy2(source, tmp_path)
        subprocess.run(
            ["sips", "--resampleWidth", str(max_width), str(tmp_path)],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        return tmp_path
    except Exception as exc:
        tmp_path.unlink(missing_ok=True)
        raise CliError(f"Could not resize '{source.name}' via sips: {exc}") from exc


# ---------------------------------------------------------------------------
# Query & Integrity Commands
# ---------------------------------------------------------------------------


def cmd_find(args: argparse.Namespace) -> None:
    _, _, db = load_db(args.db)
    matches = find_matches(db, args.query)
    if not matches:
        emit(args, f"No matches for '{args.query}'.", {"matches": []})
        return
    lines = [f"Found {len(matches)} match(es):"]
    for pid in matches:
        lines.append("  - " + describe_person_line(db, pid))
    emit(args, "\n".join(lines), {"matches": matches})


def cmd_show(args: argparse.Namespace) -> None:
    _, _, db = load_db(args.db)
    pid = resolve_person(db, args.person)
    p = db["people"][pid]
    pm_id = get_parent_marriage_id(db, pid)
    lines = [
        f"ID: {pid}",
        f"Name: {p.get('name') or '(unnamed)'}",
        f"Nickname: {p.get('nickname') or '(none)'}",
        f"Gender: {p.get('gender')}",
        f"Birth Year: {p.get('birthYear') or '(none)'}",
        f"Deceased: {'yes' if p.get('deceased') else 'no'}"
        + (f" ({p['deathYear']})" if p.get("deathYear") else ""),
        f"Note: {p.get('note') or '(none)'}",
    ]
    if pid in db.get("daughterStatus", {}):
        lines.append(f"Daughter Status Badge: {db['daughterStatus'][pid]}")

    if pm_id:
        pm = db["marriages"][pm_id]
        lines.append(
            f"Parents ({pm_id}): {display_name(db['people'].get(pm['husbandId']), pm['husbandId'])} & "
            f"{display_name(db['people'].get(pm['wifeId']), pm['wifeId'])}"
        )
        sibs = [cid for cid in pm.get("children", []) if cid != pid]
        if sibs:
            lines.append("Siblings: " + ", ".join(f"{short_name(db['people'][c], c)} ({c})" for c in sibs))
    else:
        lines.append("Parents: (none)")

    spouses = get_spouses(db, pid)
    if spouses:
        for mid, sid in spouses:
            m = db["marriages"][mid]
            extra = []
            if m.get("year"):
                extra.append(f"m. {m['year']}")
            if m.get("placeholderStatus"):
                extra.append(f"badge: {m['placeholderStatus']}")
            extra_txt = f" [{', '.join(extra)}]" if extra else ""
            lines.append(f"Marriage ({mid}): spouse {display_name(db['people'].get(sid), sid)}{extra_txt}")
            lines.append("  Children: " + format_kids_sequence(db, m.get("children", [])))
    else:
        lines.append("Marriages: (none)")

    emit(args, "\n".join(lines), {"person": p, "parentMarriageId": pm_id, "marriages": [mid for mid, _ in spouses]})


def cmd_kids(args: argparse.Namespace) -> None:
    _, _, db = load_db(args.db)
    pid = resolve_person(db, args.parent, "parent")
    mids = get_ordered_marriages(db, pid)
    if not mids:
        emit(args, f"{display_name(db['people'][pid], pid)} has no marriages/children.", {"kids": []})
        return
    if args.marriage:
        if args.marriage not in mids:
            raise CliError(f"Marriage '{args.marriage}' does not belong to '{pid}'.")
        mids = [args.marriage]
    lines: list[str] = []
    all_kids: dict[str, list[str]] = {}
    for mid in mids:
        m = db["marriages"][mid]
        sid = m["wifeId"] if db["people"][pid]["gender"] == "M" else m["husbandId"]
        kids = list(m.get("children", []))
        all_kids[mid] = kids
        lines.append(f"{display_name(db['people'][pid], pid)} & {display_name(db['people'].get(sid), sid)} [{mid}]:")
        lines.append("  " + format_kids_sequence(db, kids))
    emit(args, "\n".join(lines), {"marriages": all_kids})


def cmd_siblings(args: argparse.Namespace) -> None:
    _, _, db = load_db(args.db)
    pid = resolve_person(db, args.person)
    pm_id = get_parent_marriage_id(db, pid)
    if not pm_id:
        emit(args, f"{display_name(db['people'][pid], pid)} has no recorded parents/siblings.", {"siblings": []})
        return
    kids = list(db["marriages"][pm_id].get("children", []))
    emit(
        args,
        f"Birth order in {pm_id}: {format_kids_sequence(db, kids)}",
        {"parentMarriageId": pm_id, "children": kids},
    )


def cmd_path(args: argparse.Namespace) -> None:
    _, _, db = load_db(args.db)
    a = resolve_person(db, args.origin, "origin")
    b = resolve_person(db, args.target, "target")
    route = find_shortest_path(db, a, b)
    if not route:
        emit(args, f"No connection found between {display_name(db['people'][a], a)} and {display_name(db['people'][b], b)}.", {"steps": 0, "path": []})
        return
    steps = len(route) - 1
    lines = [f"Shortest path ({steps} step(s)):"]
    for i, (pid, rel) in enumerate(route):
        prefix = "  " if i == 0 else f"  --[{rel}]--> "
        lines.append(f"{prefix}{display_name(db['people'][pid], pid)} ({pid})")
    emit(
        args,
        "\n".join(lines),
        {"steps": steps, "path": [{"id": pid, "relation": rel} for pid, rel in route]},
    )


def cmd_branches(args: argparse.Namespace) -> None:
    _, _, db = load_db(args.db)
    lines = [f"Branches ({len(db['branches'])}):"]
    for br in db["branches"]:
        rid = br.get("rootId", "")
        gen = br.get("pinnedGen")
        gen_txt = f" | pinnedGen={gen}" if gen is not None else ""
        lines.append(
            f"  - id={br.get('id')} | label=\"{br.get('label')}\" | "
            f"root={display_name(db['people'].get(rid), rid)} ({rid}){gen_txt}"
        )
    emit(args, "\n".join(lines), {"branches": db["branches"]})


def cmd_stats(args: argparse.Namespace) -> None:
    db_dir, data_file, db = load_db(args.db)
    people = db["people"]
    marriages = db["marriages"]
    males = sum(1 for p in people.values() if p.get("gender") == "M")
    females = sum(1 for p in people.values() if p.get("gender") == "F")
    deceased = sum(1 for p in people.values() if p.get("deceased"))
    anon = sum(1 for p in people.values() if is_anonymous(p))
    total_kids_links = sum(len(m.get("children", [])) for m in marriages.values())
    img_dir = db_dir / "images"
    photos = len(list(img_dir.glob("*.jpg"))) if img_dir.is_dir() else 0
    lines = [
        f"Database: {data_file} (schema v{db.get('version')})",
        f"People: {len(people)} (M: {males}, F: {females}, deceased: {deceased}, anonymous placeholders: {anon})",
        f"Marriages: {len(marriages)} | Child links: {total_kids_links}",
        f"Branches: {len(db['branches'])} | Daughter status badges: {len(db.get('daughterStatus', {}))}",
        f"Images: {photos} JPG file(s) in {img_dir}",
    ]
    emit(
        args,
        "\n".join(lines),
        {
            "version": db.get("version"),
            "people": len(people),
            "males": males,
            "females": females,
            "deceased": deceased,
            "anonymous": anon,
            "marriages": len(marriages),
            "branches": len(db["branches"]),
            "photos": photos,
        },
    )


def cmd_validate(args: argparse.Namespace) -> None:
    _, data_file, db = load_db(args.db)
    errors = validate_v2_db(db)
    if errors:
        raise CliError(
            f"Validation FAILED for {data_file}:\n  - " + "\n  - ".join(errors),
            details={"errors": errors},
        )
    emit(
        args,
        f"OK: {data_file} passed v2 validation ({len(db['people'])} people, {len(db['marriages'])} marriages, {len(db['branches'])} branches).",
        {"valid": True, "errors": []},
    )


def cmd_repair(args: argparse.Namespace) -> None:
    db_dir, data_file, db = load_db(args.db)
    fixes: list[str] = []

    # Rebuild missing husbandWifeOrder / wifeMarriageOrder entries & drop stale ones
    for hid, mlist in list(db["husbandWifeOrder"].items()):
        valid = []
        seen = set()
        for mid in mlist:
            m = db["marriages"].get(mid)
            if m and m.get("husbandId") == hid and mid not in seen:
                valid.append(mid)
                seen.add(mid)
            else:
                fixes.append(f"Removed invalid husbandWifeOrder[{hid}] entry '{mid}'")
        db["husbandWifeOrder"][hid] = valid
    for wid, mlist in list(db["wifeMarriageOrder"].items()):
        valid = []
        seen = set()
        for mid in mlist:
            m = db["marriages"].get(mid)
            if m and m.get("wifeId") == wid and mid not in seen:
                valid.append(mid)
                seen.add(mid)
            else:
                fixes.append(f"Removed invalid wifeMarriageOrder[{wid}] entry '{mid}'")
        db["wifeMarriageOrder"][wid] = valid

    for mid, m in db["marriages"].items():
        hid, wid = m.get("husbandId"), m.get("wifeId")
        if hid in db["people"] and mid not in db["husbandWifeOrder"].get(hid, []):
            db["husbandWifeOrder"].setdefault(hid, []).append(mid)
            fixes.append(f"Added missing husbandWifeOrder[{hid}] -> '{mid}'")
        if wid in db["people"] and mid not in db["wifeMarriageOrder"].get(wid, []):
            db["wifeMarriageOrder"].setdefault(wid, []).append(mid)
            fixes.append(f"Added missing wifeMarriageOrder[{wid}] -> '{mid}'")
        # Remove dangling/duplicate child refs
        cleaned_kids: list[str] = []
        seen_k: set[str] = set()
        for cid in m.get("children", []):
            if cid not in db["people"]:
                fixes.append(f"Removed missing child '{cid}' from marriage '{mid}'")
                continue
            if cid in seen_k:
                fixes.append(f"Removed duplicate child '{cid}' from marriage '{mid}'")
                continue
            seen_k.add(cid)
            cleaned_kids.append(cid)
        m["children"] = cleaned_kids

    # Clean daughterStatus
    for pid in list(db["daughterStatus"].keys()):
        if pid not in db["people"]:
            del db["daughterStatus"][pid]
            fixes.append(f"Removed dangling daughterStatus entry '{pid}'")
        elif len(str(db["daughterStatus"][pid])) > MAX_STATUS_LEN:
            db["daughterStatus"][pid] = str(db["daughterStatus"][pid])[:MAX_STATUS_LEN]
            fixes.append(f"Truncated daughterStatus[{pid}] to {MAX_STATUS_LEN} chars")

    # Ensure unparented root males / isolated roots have branch entries & drop stale branches
    new_branches: list[dict[str, Any]] = []
    seen_roots: set[str] = set()
    for br in db["branches"]:
        rid = br.get("rootId")
        if rid not in db["people"]:
            fixes.append(f"Removed branch '{br.get('id')}' with missing root '{rid}'")
            continue
        if rid in seen_roots:
            fixes.append(f"Removed duplicate branch for root '{rid}'")
            continue
        seen_roots.add(rid)
        new_branches.append(br)
    db["branches"] = new_branches

    for pid, p in db["people"].items():
        if pid in seen_roots or get_parent_marriage_id(db, pid):
            continue
        if p["gender"] == "F" and get_ordered_marriages(db, pid):
            continue
        br = ensure_branch_for_root(db, pid)
        seen_roots.add(pid)
        fixes.append(f"Added missing branch '{br['label']}' for root '{pid}'")

    if fixes:
        save_db(db_dir, data_file, db, dry_run=args.dry_run)
        prefix = "[dry-run] Would apply" if args.dry_run else "Applied"
        emit(args, f"{prefix} {len(fixes)} fix(es):\n  - " + "\n  - ".join(fixes), {"fixes": fixes})
    else:
        save_db(db_dir, data_file, db, dry_run=True)  # validate only
        emit(args, "No repairs needed; database is already valid.", {"fixes": []})


# ---------------------------------------------------------------------------
# Backups & Restore
# ---------------------------------------------------------------------------


def cmd_backups(args: argparse.Namespace) -> None:
    db_dir, _, _ = load_db(args.db)
    bdir = db_dir / "backups"
    files = sorted(bdir.glob("data-*.js"), reverse=True) if bdir.is_dir() else []
    if not files:
        emit(args, "No backups found.", {"backups": []})
        return
    lines = [f"Backups in {bdir} ({len(files)}):"]
    for f in files:
        lines.append(f"  - {f.name}")
    emit(args, "\n".join(lines), {"backups": [f.name for f in files]})


def cmd_restore(args: argparse.Namespace) -> None:
    db_dir, data_file, _ = load_db(args.db)
    bdir = db_dir / "backups"
    files = sorted(bdir.glob("data-*.js"), reverse=True) if bdir.is_dir() else []
    if not files:
        raise CliError(f"No backups found in '{bdir}'.")
    if args.backup:
        src = bdir / args.backup
        if not src.is_file():
            raise CliError(f"Backup '{args.backup}' not found in '{bdir}'.")
    else:
        src = files[0]
    if args.dry_run:
        emit(args, f"[dry-run] Would restore '{src.name}' -> '{data_file}'.", {"backup": src.name})
        return
    atomic_write_bytes(data_file, src.read_bytes())
    emit(args, f"Restored '{src.name}' -> '{data_file}'.", {"restored": src.name})


# ---------------------------------------------------------------------------
# Add Relative Commands
# ---------------------------------------------------------------------------


def cmd_add_child(args: argparse.Namespace) -> None:
    db_dir, data_file, db = load_db(args.db)
    parent_id = resolve_person(db, args.parent, "parent")
    gender = parse_gender(args.gender)
    name = clean_name_input(args.name)
    deceased, death_year, note = apply_life_args(args)
    mid, anon_spouse = ensure_parent_marriage(
        db, parent_id, explicit_marriage_id=args.marriage, spouse_name=args.spouse_name or ""
    )
    cid = generate_person_id(db, name)
    db["people"][cid] = make_person(
        cid,
        name,
        gender,
        nickname=args.nickname or "",
        birth_year=args.birth_year or "",
        death_year=death_year,
        deceased=deceased,
        note=note,
    )
    insert_child(db, mid, cid, args.position)
    save_db(db_dir, data_file, db, dry_run=args.dry_run)
    extra = f" (created anonymous spouse '{anon_spouse}')" if anon_spouse else ""
    prefix = "[dry-run] Would add" if args.dry_run else "Added"
    emit(
        args,
        f"{prefix} {display_name(db['people'][cid], cid)} [id={cid}, {gender}] to marriage {mid}{extra}.",
        {"id": cid, "marriageId": mid, "anonSpouseId": anon_spouse},
    )


def cmd_add_children(args: argparse.Namespace) -> None:
    db_dir, data_file, db = load_db(args.db)
    parent_id = resolve_person(db, args.parent, "parent")
    names = parse_ordered_tokens(args.names)
    if not names:
        raise CliError("No child names provided in --names.")
    boys = {n.lower() for n in parse_ordered_tokens(args.boys or "")}
    girls = {n.lower() for n in parse_ordered_tokens(args.girls or "")}
    overlap = boys & girls
    if overlap:
        raise CliError(f"Names listed in both --boys and --girls: {', '.join(sorted(overlap))}")

    if args.default_gender:
        default_g = parse_gender(args.default_gender)
    elif boys and not girls:
        default_g = "F"
    elif girls and not boys:
        default_g = "M"
    else:
        raise CliError("Pass --boys, --girls, or --default-gender so every child's gender is unambiguous.")

    mid, anon_spouse = ensure_parent_marriage(
        db, parent_id, explicit_marriage_id=args.marriage, spouse_name=args.spouse_name or ""
    )
    added: list[dict[str, str]] = []
    for raw_name in names:
        nl = raw_name.lower()
        if nl in boys:
            g = "M"
        elif nl in girls:
            g = "F"
        else:
            g = default_g
        cid = generate_person_id(db, raw_name)
        db["people"][cid] = make_person(cid, raw_name, g)
        insert_child(db, mid, cid, "end")
        added.append({"id": cid, "name": raw_name, "gender": g})

    save_db(db_dir, data_file, db, dry_run=args.dry_run)
    prefix = "[dry-run] Would add" if args.dry_run else "Added"
    summary = ", ".join(f"{a['name']} ({a['gender']}, id={a['id']})" for a in added)
    emit(
        args,
        f"{prefix} {len(added)} child(ren) to marriage {mid}: {summary}.",
        {"marriageId": mid, "added": added, "anonSpouseId": anon_spouse},
    )


def cmd_add_spouse(args: argparse.Namespace) -> None:
    db_dir, data_file, db = load_db(args.db)
    pid = resolve_person(db, args.person)
    person = db["people"][pid]
    gender = parse_gender(args.gender, default=opposite_gender(person["gender"]))
    if gender == person["gender"]:
        raise CliError(f"Spouse must have opposite gender to '{pid}' ({person['gender']}).")
    deceased, death_year, note = apply_life_args(args)
    name = clean_name_input(args.name)

    # Check if person already has an unnamed placeholder spouse to replace in place
    if not args.new_marriage:
        for mid, sid in get_spouses(db, pid):
            if is_anonymous(db["people"].get(sid)):
                sp = db["people"][sid]
                sp["name"] = name
                sp["nickname"] = args.nickname or sp.get("nickname", "")
                sp["birthYear"] = args.birth_year or sp.get("birthYear", "")
                sp["deathYear"] = death_year or sp.get("deathYear", "")
                sp["deceased"] = deceased or sp.get("deceased", False)
                sp["note"] = note or sp.get("note", "")
                if args.year:
                    db["marriages"][mid]["year"] = args.year
                save_db(db_dir, data_file, db, dry_run=args.dry_run)
                prefix = "[dry-run] Would fill" if args.dry_run else "Filled"
                emit(
                    args,
                    f"{prefix} anonymous spouse slot [id={sid}] of {display_name(person, pid)} with {display_name(sp, sid)} (marriage {mid}).",
                    {"id": sid, "marriageId": mid, "replacedAnonymous": True},
                )
                return

    sid = generate_person_id(db, name)
    db["people"][sid] = make_person(
        sid,
        name,
        gender,
        nickname=args.nickname or "",
        birth_year=args.birth_year or "",
        death_year=death_year,
        deceased=deceased,
        note=note,
    )
    mid = create_marriage(db, pid, sid, year=args.year or "")
    save_db(db_dir, data_file, db, dry_run=args.dry_run)
    prefix = "[dry-run] Would marry" if args.dry_run else "Married"
    emit(
        args,
        f"{prefix} {display_name(person, pid)} to {display_name(db['people'][sid], sid)} [id={sid}, marriage={mid}].",
        {"id": sid, "marriageId": mid, "replacedAnonymous": False},
    )


def cmd_add_parent(args: argparse.Namespace) -> None:
    db_dir, data_file, db = load_db(args.db)
    pid = resolve_person(db, args.person)
    role = args.role.lower()
    gender = "M" if role == "father" else "F"
    if args.gender and parse_gender(args.gender) != gender:
        raise CliError(f"--role {role} requires gender {gender}.")
    name = clean_name_input(args.name)
    deceased, death_year, note = apply_life_args(args)

    pm_id = get_parent_marriage_id(db, pid)
    if not pm_id:
        pm_id = ensure_virtual_parents_for(db, pid)
    pm = db["marriages"][pm_id]
    slot_id = pm["husbandId"] if gender == "M" else pm["wifeId"]
    slot_person = db["people"][slot_id]

    if is_anonymous(slot_person):
        slot_person["name"] = name
        slot_person["nickname"] = args.nickname or slot_person.get("nickname", "")
        slot_person["birthYear"] = args.birth_year or slot_person.get("birthYear", "")
        slot_person["deathYear"] = death_year or slot_person.get("deathYear", "")
        slot_person["deceased"] = deceased or slot_person.get("deceased", False)
        slot_person["note"] = note or slot_person.get("note", "")
        save_db(db_dir, data_file, db, dry_run=args.dry_run)
        prefix = "[dry-run] Would fill" if args.dry_run else "Set"
        emit(
            args,
            f"{prefix} {role} of {display_name(db['people'][pid], pid)}: {display_name(slot_person, slot_id)} [id={slot_id}, marriage={pm_id}].",
            {"id": slot_id, "marriageId": pm_id},
        )
        return

    raise CliError(
        f"{display_name(db['people'][pid], pid)} already has a named {role}: "
        f"{display_name(slot_person, slot_id)} [id={slot_id}]. "
        f"Use `update {slot_id} --name \"...\"` to rename them."
    )


def cmd_add_inlaw(args: argparse.Namespace) -> None:
    db_dir, data_file, db = load_db(args.db)
    pid = resolve_person(db, args.person)
    person = db["people"][pid]
    relation = args.relation.lower()
    name = clean_name_input(args.name)
    deceased, death_year, note = apply_life_args(args)

    if relation in {"mother-in-law", "father-in-law", "brother-in-law", "sister-in-law"}:
        spouses = get_spouses(db, pid)
        if not spouses:
            raise CliError(f"{display_name(person, pid)} has no spouse yet. Add a spouse first with `add-spouse`.")
        if args.marriage:
            matches = [(mid, sid) for mid, sid in spouses if mid == args.marriage]
            if not matches:
                raise CliError(f"Marriage '{args.marriage}' does not belong to '{pid}'.")
            _, spouse_id = matches[0]
        elif len(spouses) == 1:
            _, spouse_id = spouses[0]
        else:
            opts = "\n".join(f"  - --marriage {mid} (spouse: {display_name(db['people'][sid], sid)})" for mid, sid in spouses)
            raise CliError(f"Multiple marriages for '{pid}'. Re-run with --marriage:\n{opts}", exit_code=2)

        if relation in {"mother-in-law", "father-in-law"}:
            target_g = "F" if relation == "mother-in-law" else "M"
            sub = argparse.Namespace(**vars(args))
            sub.person = spouse_id
            sub.role = "mother" if target_g == "F" else "father"
            sub.gender = target_g
            cmd_add_parent(sub)
            return
        target_g = "M" if relation == "brother-in-law" else "F"
        pm_id = ensure_virtual_parents_for(db, spouse_id)
        new_id = generate_person_id(db, name)
        db["people"][new_id] = make_person(
            new_id, name, target_g,
            nickname=args.nickname or "",
            birth_year=args.birth_year or "",
            death_year=death_year,
            deceased=deceased,
            note=note,
        )
        insert_child(db, pm_id, new_id, "end")
        save_db(db_dir, data_file, db, dry_run=args.dry_run)
        prefix = "[dry-run] Would add" if args.dry_run else "Added"
        emit(
            args,
            f"{prefix} {relation} {display_name(db['people'][new_id], new_id)} [id={new_id}] as sibling of {display_name(db['people'][spouse_id], spouse_id)}.",
            {"id": new_id, "spouseId": spouse_id, "marriageId": pm_id},
        )
        return

    # son-in-law / daughter-in-law
    child_gender = "F" if relation == "son-in-law" else "M"
    spouse_gender = opposite_gender(child_gender)
    candidates: list[str] = []
    for mid in get_ordered_marriages(db, pid):
        for cid in db["marriages"][mid].get("children", []):
            if db["people"][cid]["gender"] == child_gender and not get_ordered_marriages(db, cid):
                candidates.append(cid)
    if not candidates:
        raise CliError(f"No unmarried {'daughter' if child_gender == 'F' else 'son'} found for '{pid}'. Use `add-spouse` on the exact child ID instead.")
    if len(candidates) > 1:
        opts = "\n".join(f"  - {describe_person_line(db, cid)}" for cid in candidates)
        raise CliError(f"Multiple unmarried children match; run `add-spouse --person <id> --name \"{name}\"`:\n{opts}", exit_code=2)
    child_id = candidates[0]
    new_id = generate_person_id(db, name)
    db["people"][new_id] = make_person(
        new_id, name, spouse_gender,
        nickname=args.nickname or "",
        birth_year=args.birth_year or "",
        death_year=death_year,
        deceased=deceased,
        note=note,
    )
    mid = create_marriage(db, child_id, new_id)
    save_db(db_dir, data_file, db, dry_run=args.dry_run)
    prefix = "[dry-run] Would add" if args.dry_run else "Added"
    emit(
        args,
        f"{prefix} {relation} {display_name(db['people'][new_id], new_id)} [id={new_id}] married to {display_name(db['people'][child_id], child_id)} (marriage {mid}).",
        {"id": new_id, "childId": child_id, "marriageId": mid},
    )


def cmd_add_sibling(args: argparse.Namespace) -> None:
    db_dir, data_file, db = load_db(args.db)
    pid = resolve_person(db, args.person)
    gender = parse_gender(args.gender)
    name = clean_name_input(args.name)
    deceased, death_year, note = apply_life_args(args)
    pm_id = ensure_virtual_parents_for(db, pid)

    pos = args.position or "end"
    if args.elder:
        pos = f"before:{pid}"
    elif args.younger:
        pos = f"after:{pid}"

    sib_id = generate_person_id(db, name)
    db["people"][sib_id] = make_person(
        sib_id, name, gender,
        nickname=args.nickname or "",
        birth_year=args.birth_year or "",
        death_year=death_year,
        deceased=deceased,
        note=note,
    )
    insert_child(db, pm_id, sib_id, pos)
    if args.spouse_name:
        sp_id = generate_person_id(db, args.spouse_name)
        db["people"][sp_id] = make_person(sp_id, args.spouse_name, opposite_gender(gender))
        create_marriage(db, sib_id, sp_id)

    save_db(db_dir, data_file, db, dry_run=args.dry_run)
    prefix = "[dry-run] Would add" if args.dry_run else "Added"
    emit(
        args,
        f"{prefix} sibling {display_name(db['people'][sib_id], sib_id)} [id={sib_id}, {gender}] in marriage {pm_id}.\n"
        f"Order: {format_kids_sequence(db, db['marriages'][pm_id]['children'])}",
        {"id": sib_id, "parentMarriageId": pm_id},
    )


def cmd_add_aunt_uncle(args: argparse.Namespace) -> None:
    db_dir, data_file, db = load_db(args.db)
    pid = resolve_person(db, args.person)
    gender = parse_gender(args.gender)
    name = clean_name_input(args.name)
    deceased, death_year, note = apply_life_args(args)

    pm_id = ensure_virtual_parents_for(db, pid)
    pm = db["marriages"][pm_id]
    if args.side == "paternal":
        target_parent = pm["husbandId"]
    elif args.side == "maternal":
        target_parent = pm["wifeId"]
    else:
        # Prefer whichever parent already connects to grandparents
        if get_parent_marriage_id(db, pm["husbandId"]):
            target_parent = pm["husbandId"]
        elif get_parent_marriage_id(db, pm["wifeId"]):
            target_parent = pm["wifeId"]
        else:
            target_parent = pm["husbandId"]

    gp_mid = ensure_virtual_parents_for(db, target_parent)
    au_id = generate_person_id(db, name)
    db["people"][au_id] = make_person(
        au_id, name, gender,
        nickname=args.nickname or "",
        birth_year=args.birth_year or "",
        death_year=death_year,
        deceased=deceased,
        note=note,
    )
    insert_child(db, gp_mid, au_id, "end")
    save_db(db_dir, data_file, db, dry_run=args.dry_run)
    prefix = "[dry-run] Would add" if args.dry_run else "Added"
    emit(
        args,
        f"{prefix} {'uncle' if gender == 'M' else 'aunt'} {display_name(db['people'][au_id], au_id)} "
        f"[id={au_id}] as sibling of {display_name(db['people'][target_parent], target_parent)} (grandparent marriage {gp_mid}).",
        {"id": au_id, "parentId": target_parent, "grandparentMarriageId": gp_mid},
    )


def cmd_add_root(args: argparse.Namespace) -> None:
    db_dir, data_file, db = load_db(args.db)
    gender = parse_gender(args.gender)
    name = clean_name_input(args.name)
    deceased, death_year, note = apply_life_args(args)
    rid = generate_person_id(db, name)
    db["people"][rid] = make_person(
        rid, name, gender,
        nickname=args.nickname or "",
        birth_year=args.birth_year or "",
        death_year=death_year,
        deceased=deceased,
        note=note,
    )
    mid = None
    if args.spouse_name:
        sid = generate_person_id(db, args.spouse_name)
        db["people"][sid] = make_person(sid, args.spouse_name, opposite_gender(gender))
        mid = create_marriage(db, rid, sid)
    br = ensure_branch_for_root(db, rid, args.branch_label)
    save_db(db_dir, data_file, db, dry_run=args.dry_run)
    prefix = "[dry-run] Would add" if args.dry_run else "Added"
    emit(
        args,
        f"{prefix} root {display_name(db['people'][rid], rid)} [id={rid}] in branch '{br['label']}' (id={br['id']}).",
        {"id": rid, "branchId": br["id"], "branchLabel": br["label"], "marriageId": mid},
    )


# ---------------------------------------------------------------------------
# Update & Remove Commands
# ---------------------------------------------------------------------------


def cmd_update(args: argparse.Namespace) -> None:
    db_dir, data_file, db = load_db(args.db)
    pid = resolve_person(db, args.person)
    p = db["people"][pid]
    changes: list[str] = []

    if args.name is not None:
        new_name = clean_name_input(args.name)
        changes.append(f"name: {p['name']!r} -> {new_name!r}")
        p["name"] = new_name
    elif args.surname is not None:
        sn = args.surname.strip()
        parts = [pt for pt in (p.get("name") or "").split() if pt]
        new_name = f"{parts[0]} {sn}" if len(parts) == 1 else (" ".join(parts[:-1] + [sn]) if len(parts) >= 2 else sn)
        changes.append(f"name: {p['name']!r} -> {new_name!r}")
        p["name"] = new_name

    if args.clear_nickname:
        changes.append(f"nickname: {p.get('nickname')!r} -> ''")
        p["nickname"] = ""
    elif args.nickname is not None:
        changes.append(f"nickname: {p.get('nickname')!r} -> {args.nickname.strip()!r}")
        p["nickname"] = args.nickname.strip()

    if args.birth_year is not None:
        changes.append(f"birthYear: {p.get('birthYear')!r} -> {args.birth_year.strip()!r}")
        p["birthYear"] = args.birth_year.strip()

    if args.death_year is not None:
        changes.append(f"deathYear: {p.get('deathYear')!r} -> {args.death_year.strip()!r}")
        p["deathYear"] = args.death_year.strip()
        if args.death_year.strip():
            p["deceased"] = True

    if args.clear_note or args.clear_life:
        changes.append(f"note: {p.get('note')!r} -> ''")
        p["note"] = ""
    elif args.note is not None:
        changes.append(f"note: {p.get('note')!r} -> {args.note.strip()!r}")
        p["note"] = args.note.strip()
    elif args.life is not None:
        dec, dy, note = parse_death_fields(args.life, bool(p.get("deceased")))
        changes.append(f"note: {p.get('note')!r} -> {note!r}")
        p["note"] = note
        if dec:
            p["deceased"] = True
        if dy:
            p["deathYear"] = dy

    if args.gender is not None:
        new_g = parse_gender(args.gender)
        if new_g != p["gender"]:
            if get_ordered_marriages(db, pid):
                raise CliError(
                    f"Cannot change gender of married person '{pid}' (marriages require opposite-gender husband/wife). "
                    "Edit in the app UI or remove/recreate the marriage."
                )
            changes.append(f"gender: {p['gender']} -> {new_g}")
            p["gender"] = new_g

    dec_arg = args.deceased if args.deceased is not None else args.late
    if dec_arg is not None:
        flag = parse_bool(dec_arg)
        changes.append(f"deceased: {p.get('deceased')} -> {flag}")
        p["deceased"] = flag
        if not flag:
            p["deathYear"] = ""

    if not changes:
        emit(args, f"No changes specified for {display_name(p, pid)}.", {"id": pid, "changes": []})
        return

    save_db(db_dir, data_file, db, dry_run=args.dry_run)
    prefix = "[dry-run] Would update" if args.dry_run else "Updated"
    emit(args, f"{prefix} {display_name(p, pid)} [id={pid}]:\n  - " + "\n  - ".join(changes), {"id": pid, "changes": changes})


def cmd_mark_deceased(args: argparse.Namespace) -> None:
    db_dir, data_file, db = load_db(args.db)
    pid = resolve_person(db, args.person)
    p = db["people"][pid]
    death_year = ""
    if args.year:
        death_year = str(args.year).strip()
    elif args.date:
        death_year = str(args.date).strip()
    elif args.relative:
        death_year = resolve_relative_date(args.relative)
    elif args.age:
        death_year = f"{args.age}yo"

    p["deceased"] = True
    if death_year:
        p["deathYear"] = death_year
    if args.note:
        existing = (p.get("note") or "").strip()
        p["note"] = f"{existing}, {args.note.strip()}" if existing else args.note.strip()

    save_db(db_dir, data_file, db, dry_run=args.dry_run)
    prefix = "[dry-run] Would mark" if args.dry_run else "Marked"
    emit(
        args,
        f"{prefix} {display_name(p, pid)} [id={pid}] as deceased"
        + (f" ({p['deathYear']})" if p.get("deathYear") else "")
        + ".",
        {"id": pid, "deceased": True, "deathYear": p.get("deathYear", ""), "note": p.get("note", "")},
    )


def cmd_set_status(args: argparse.Namespace) -> None:
    db_dir, data_file, db = load_db(args.db)
    label = str(args.label or "").strip()
    if len(label) > MAX_STATUS_LEN:
        raise CliError(f"Status badge must be at most {MAX_STATUS_LEN} characters (got {len(label)}).")
    if args.marriage:
        mid = args.marriage
        if mid not in db["marriages"]:
            raise CliError(f"Marriage '{mid}' not found.")
        db["marriages"][mid]["placeholderStatus"] = label
        save_db(db_dir, data_file, db, dry_run=args.dry_run)
        prefix = "[dry-run] Would set" if args.dry_run else "Set"
        emit(args, f"{prefix} marriage '{mid}' placeholderStatus to {label!r}.", {"marriageId": mid, "label": label})
        return
    if not args.person:
        raise CliError("Pass --person <id> or --marriage <id>.")
    pid = resolve_person(db, args.person)
    if label:
        db["daughterStatus"][pid] = label
    else:
        db["daughterStatus"].pop(pid, None)
    save_db(db_dir, data_file, db, dry_run=args.dry_run)
    prefix = "[dry-run] Would set" if args.dry_run else "Set"
    emit(args, f"{prefix} daughterStatus[{pid}] to {label!r}.", {"id": pid, "label": label})


def cmd_set_parents(args: argparse.Namespace) -> None:
    db_dir, data_file, db = load_db(args.db)
    pid = resolve_person(db, args.person)
    parent_id = resolve_person(db, args.parent, "parent")
    new_mid, anon_spouse = ensure_parent_marriage(db, parent_id, explicit_marriage_id=args.marriage)
    old_mid = get_parent_marriage_id(db, pid)
    if old_mid == new_mid:
        emit(args, f"{display_name(db['people'][pid], pid)} is already a child of marriage {new_mid}.", {"id": pid, "marriageId": new_mid})
        return
    if old_mid:
        db["marriages"][old_mid]["children"] = [c for c in db["marriages"][old_mid]["children"] if c != pid]
    insert_child(db, new_mid, pid, "end")
    remove_branch_if_root(db, pid)
    save_db(db_dir, data_file, db, dry_run=args.dry_run)
    prefix = "[dry-run] Would move" if args.dry_run else "Moved"
    emit(
        args,
        f"{prefix} {display_name(db['people'][pid], pid)} [id={pid}] under marriage {new_mid}.",
        {"id": pid, "oldMarriageId": old_mid, "newMarriageId": new_mid, "anonSpouseId": anon_spouse},
    )


def cmd_remove(args: argparse.Namespace) -> None:
    db_dir, data_file, db = load_db(args.db)
    pid = resolve_person(db, args.person)
    person = db["people"][pid]
    mids = get_ordered_marriages(db, pid)
    has_kids = any(db["marriages"][m]["children"] for m in mids)
    if (mids or has_kids) and not args.force:
        raise CliError(
            f"{display_name(person, pid)} has {len(mids)} marriage(s) "
            f"{'with children' if has_kids else ''}. Re-run with --force only if the user confirmed."
        )
    # Remove from parent marriage
    pm_id = get_parent_marriage_id(db, pid)
    if pm_id:
        db["marriages"][pm_id]["children"] = [c for c in db["marriages"][pm_id]["children"] if c != pid]
    # Remove marriages involving pid
    for mid in mids:
        m = db["marriages"].pop(mid, None)
        if not m:
            continue
        other = m["wifeId"] if m["husbandId"] == pid else m["husbandId"]
        db["husbandWifeOrder"].pop(pid, None)
        db["wifeMarriageOrder"].pop(pid, None)
        if other in db["husbandWifeOrder"]:
            db["husbandWifeOrder"][other] = [x for x in db["husbandWifeOrder"][other] if x != mid]
        if other in db["wifeMarriageOrder"]:
            db["wifeMarriageOrder"][other] = [x for x in db["wifeMarriageOrder"][other] if x != mid]
        # Any orphaned children become branch roots
        for cid in m.get("children", []):
            if cid in db["people"]:
                ensure_branch_for_root(db, cid)
    db["daughterStatus"].pop(pid, None)
    remove_branch_if_root(db, pid)
    del db["people"][pid]
    save_db(db_dir, data_file, db, dry_run=args.dry_run)
    prefix = "[dry-run] Would remove" if args.dry_run else "Removed"
    emit(args, f"{prefix} {display_name(person, pid)} [id={pid}].", {"removed": pid})


# ---------------------------------------------------------------------------
# Ordering Commands (Children & Marriages)
# ---------------------------------------------------------------------------


def get_parent_marriage_for_ordering(db: dict[str, Any], parent_query: str, marriage_arg: str | None) -> str:
    parent_id = resolve_person(db, parent_query, "parent")
    mids = get_ordered_marriages(db, parent_id)
    if not mids:
        raise CliError(f"{display_name(db['people'][parent_id], parent_id)} has no marriages/children.")
    if marriage_arg:
        if marriage_arg not in mids:
            raise CliError(f"Marriage '{marriage_arg}' does not belong to '{parent_id}'.")
        return marriage_arg
    if len(mids) > 1:
        opts = "\n".join(
            f"  - --marriage {m} (children: {len(db['marriages'][m]['children'])})" for m in mids
        )
        raise CliError(f"Multiple marriages for '{parent_id}'. Re-run with --marriage:\n{opts}", exit_code=2)
    return mids[0]


def cmd_set_kids_order(args: argparse.Namespace) -> None:
    db_dir, data_file, db = load_db(args.db)
    mid = get_parent_marriage_for_ordering(db, args.parent, args.marriage)
    kids = list(db["marriages"][mid].get("children", []))
    before_txt = format_kids_sequence(db, kids)
    tokens = parse_ordered_tokens(args.order)
    if not tokens:
        raise CliError("No children provided in --order.")

    resolved: list[str] = []
    for tok in tokens:
        cid = resolve_child_token(db, kids, tok)
        if cid in resolved:
            raise CliError(f"Duplicate child '{cid}' in --order.")
        resolved.append(cid)

    missing = [cid for cid in kids if cid not in resolved]
    if missing and args.strict:
        raise CliError(f"Strict mode: missing children in --order: {', '.join(missing)}")
    new_order = resolved + missing
    db["marriages"][mid]["children"] = new_order
    save_db(db_dir, data_file, db, dry_run=args.dry_run)
    emit(
        args,
        f"Marriage {mid}:\n  Before: {before_txt}\n  After:  {format_kids_sequence(db, new_order)}",
        {"marriageId": mid, "before": kids, "after": new_order},
    )


def cmd_place_kid(args: argparse.Namespace) -> None:
    db_dir, data_file, db = load_db(args.db)
    if args.elder and args.younger:
        subject_q, before_q = args.elder, args.younger
    elif args.person:
        subject_q, before_q = args.person, args.before
    else:
        raise CliError("Pass either (--elder A --younger B) or (--person A --before|--after|--first|--last|--index).")

    pid = resolve_person(db, subject_q, "child")
    pm_id = get_parent_marriage_id(db, pid)
    if not pm_id:
        raise CliError(f"{display_name(db['people'][pid], pid)} has no parent marriage.")
    kids = list(db["marriages"][pm_id].get("children", []))
    before_txt = format_kids_sequence(db, kids)
    kids.remove(pid)

    if before_q:
        ref = resolve_child_token(db, kids, before_q)
        kids.insert(kids.index(ref), pid)
    elif args.after:
        ref = resolve_child_token(db, kids, args.after)
        kids.insert(kids.index(ref) + 1, pid)
    elif args.first:
        kids.insert(0, pid)
    elif args.last:
        kids.append(pid)
    elif args.index is not None:
        idx = max(0, min(len(kids), args.index))
        kids.insert(idx, pid)
    else:
        raise CliError("Specify a target position (--younger, --before, --after, --first, --last, or --index).")

    db["marriages"][pm_id]["children"] = kids
    save_db(db_dir, data_file, db, dry_run=args.dry_run)
    emit(
        args,
        f"Marriage {pm_id}:\n  Before: {before_txt}\n  After:  {format_kids_sequence(db, kids)}",
        {"marriageId": pm_id, "after": kids},
    )


def cmd_swap_kids(args: argparse.Namespace) -> None:
    db_dir, data_file, db = load_db(args.db)
    a = resolve_person(db, args.a, "first child")
    b = resolve_person(db, args.b, "second child")
    pm_a = get_parent_marriage_id(db, a)
    pm_b = get_parent_marriage_id(db, b)
    if not pm_a or pm_a != pm_b:
        raise CliError(f"'{a}' and '{b}' are not siblings in the same parent marriage.")
    kids = list(db["marriages"][pm_a].get("children", []))
    before_txt = format_kids_sequence(db, kids)
    ia, ib = kids.index(a), kids.index(b)
    kids[ia], kids[ib] = kids[ib], kids[ia]
    db["marriages"][pm_a]["children"] = kids
    save_db(db_dir, data_file, db, dry_run=args.dry_run)
    emit(
        args,
        f"Marriage {pm_a}:\n  Before: {before_txt}\n  After:  {format_kids_sequence(db, kids)}",
        {"marriageId": pm_a, "after": kids},
    )


def cmd_reverse_kids(args: argparse.Namespace) -> None:
    db_dir, data_file, db = load_db(args.db)
    mid = get_parent_marriage_for_ordering(db, args.parent, args.marriage)
    kids = list(db["marriages"][mid].get("children", []))
    before_txt = format_kids_sequence(db, kids)
    new_kids = list(reversed(kids))
    db["marriages"][mid]["children"] = new_kids
    save_db(db_dir, data_file, db, dry_run=args.dry_run)
    emit(
        args,
        f"Marriage {mid}:\n  Before: {before_txt}\n  After:  {format_kids_sequence(db, new_kids)}",
        {"marriageId": mid, "before": kids, "after": new_kids},
    )


def cmd_reorder_marriages(args: argparse.Namespace) -> None:
    db_dir, data_file, db = load_db(args.db)
    pid = resolve_person(db, args.person)
    existing = get_ordered_marriages(db, pid)
    tokens = parse_ordered_tokens(args.order)
    if not tokens:
        raise CliError("No marriage IDs provided in --order.")
    for mid in tokens:
        if mid not in existing:
            raise CliError(f"Marriage '{mid}' does not belong to '{pid}'. Valid: {', '.join(existing)}")
    new_order = list(dict.fromkeys(tokens + [m for m in existing if m not in tokens]))
    key = "husbandWifeOrder" if db["people"][pid]["gender"] == "M" else "wifeMarriageOrder"
    db[key][pid] = new_order
    save_db(db_dir, data_file, db, dry_run=args.dry_run)
    emit(
        args,
        f"Updated {key}[{pid}]: {' -> '.join(new_order)}",
        {"id": pid, "before": existing, "after": new_order},
    )


# ---------------------------------------------------------------------------
# Branch Commands
# ---------------------------------------------------------------------------


def cmd_rename_branch(args: argparse.Namespace) -> None:
    db_dir, data_file, db = load_db(args.db)
    br = resolve_branch(db, args.branch)
    old = br.get("label", "")
    br["label"] = args.label.strip()
    save_db(db_dir, data_file, db, dry_run=args.dry_run)
    prefix = "[dry-run] Would rename" if args.dry_run else "Renamed"
    emit(args, f"{prefix} branch '{br['id']}': \"{old}\" -> \"{br['label']}\".", {"branch": br})


def cmd_set_branch_gen(args: argparse.Namespace) -> None:
    db_dir, data_file, db = load_db(args.db)
    br = resolve_branch(db, args.branch)
    val = str(args.pinned_gen).strip().lower()
    br["pinnedGen"] = None if val in {"auto", "none", "null", ""} else int(val)
    save_db(db_dir, data_file, db, dry_run=args.dry_run)
    prefix = "[dry-run] Would set" if args.dry_run else "Set"
    emit(args, f"{prefix} branch '{br['id']}' pinnedGen to {br['pinnedGen']!r}.", {"branch": br})


# ---------------------------------------------------------------------------
# Photo & ID Management Commands
# ---------------------------------------------------------------------------


def cmd_check_photos(args: argparse.Namespace) -> None:
    db_dir, _, db = load_db(args.db)
    img_dir = db_dir / "images"
    existing_files = {p.stem: p.name for p in img_dir.glob("*.jpg")} if img_dir.is_dir() else {}
    people = db["people"]
    missing = sorted(pid for pid, p in people.items() if pid not in existing_files and not is_anonymous(p))
    orphaned = sorted(name for stem, name in existing_files.items() if stem not in people)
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


def cmd_add_photo(args: argparse.Namespace) -> None:
    db_dir, _, db = load_db(args.db)
    pid = resolve_person(db, args.person)
    src = Path(args.file).expanduser()
    if not src.is_file():
        raise CliError(f"Image file not found: {src}")
    img_dir = db_dir / "images"
    target = img_dir / f"{pid}.jpg"
    if target.exists() and not args.overwrite:
        raise CliError(f"Photo already exists at '{target}'. Pass --overwrite to replace it.")
    raw = src.read_bytes()
    resized = ensure_jpeg_max_width(raw, MAX_IMAGE_WIDTH)
    if args.dry_run:
        emit(args, f"[dry-run] Would write resized portrait ({len(resized)} bytes, max {MAX_IMAGE_WIDTH}px wide) to '{target}'.")
        return
    atomic_write_bytes(target, resized)
    emit(args, f"Saved portrait for {display_name(db['people'][pid], pid)} to '{target}' ({len(resized)} bytes).", {"path": str(target)})


def cmd_resize_photos(args: argparse.Namespace) -> None:
    db_dir, _, _ = load_db(args.db)
    img_dir = db_dir / "images"
    photos = sorted(
        (p for p in img_dir.iterdir() if p.is_file() and p.suffix.lower() == ".jpg"),
        key=lambda p: p.name.lower(),
    ) if img_dir.is_dir() else []
    oversized = [(p, image_width(p)) for p in photos]
    oversized = [(p, w) for p, w in oversized if w > MAX_IMAGE_WIDTH]
    if args.dry_run:
        if oversized:
            details = "\n  - ".join(f"{p.name}: {w}px -> {MAX_IMAGE_WIDTH}px" for p, w in oversized)
            emit(args, f"[dry-run] Would resize {len(oversized)} photo(s):\n  - {details}", {"wouldResize": [p.name for p, _ in oversized]})
        else:
            emit(args, f"[dry-run] No photos exceed {MAX_IMAGE_WIDTH}px wide.", {"wouldResize": []})
        return
    pending: list[tuple[Path, Path]] = []
    try:
        for path, _ in oversized:
            tmp = resized_photo_temp(path, MAX_IMAGE_WIDTH)
            pending.append((path, tmp))
            shutil.copystat(path, tmp)
        for original, tmp in pending:
            os.replace(tmp, original)
    finally:
        for _, tmp in pending:
            tmp.unlink(missing_ok=True)
    names = [p.name for p, _ in oversized]
    msg = (
        f"Resized {len(names)} photo(s) to at most {MAX_IMAGE_WIDTH}px wide: {', '.join(names)}."
        if names else f"No photos exceed {MAX_IMAGE_WIDTH}px wide."
    )
    emit(args, msg, {"resized": names})


def cmd_cleanup_photo_duplicates(args: argparse.Namespace) -> None:
    db_dir, _, _ = load_db(args.db)
    img_dir = db_dir / "images"
    photos = sorted(
        (p for p in img_dir.iterdir() if p.is_file() and p.suffix.lower() == ".jpg"),
        key=lambda p: p.name.lower(),
    ) if img_dir.is_dir() else []
    by_stem = {p.stem.lower(): p for p in photos}
    groups: dict[str, list[Path]] = {}
    for p in photos:
        m = PHOTO_DUPLICATE_SUFFIX.fullmatch(p.stem)
        if m:
            base = m.group("base").lower()
            if base in by_stem:
                groups.setdefault(base, []).append(p)

    removals: set[Path] = set()
    promotions: list[tuple[Path, Path]] = []
    notes: list[str] = []
    for base_stem, dups in sorted(groups.items()):
        base = by_stem[base_stem]
        bw = image_width(base)
        dw = [(p, image_width(p)) for p in dups]
        if bw <= MAX_IMAGE_WIDTH:
            for p, w in dw:
                if w > MAX_IMAGE_WIDTH:
                    removals.add(p)
                    notes.append(f"{p.name} ({w}px) -> remove; keep {base.name} ({bw}px)")
            continue
        resized = [(p, w) for p, w in dw if w <= MAX_IMAGE_WIDTH]
        if not resized:
            continue
        keeper, kw = max(resized, key=lambda x: (x[1], x[0].name.lower()))
        promotions.append((keeper, base))
        notes.append(f"{keeper.name} ({kw}px) -> promote to {base.name} (replacing {bw}px)")
        for p, w in dw:
            if p != keeper and w > MAX_IMAGE_WIDTH:
                removals.add(p)
                notes.append(f"{p.name} ({w}px) -> remove")

    if args.dry_run:
        msg = (
            f"[dry-run] Planned {len(promotions)} promotion(s) and {len(removals)} removal(s):\n  - " + "\n  - ".join(notes)
            if notes else "[dry-run] No eligible full-size duplicate photos found."
        )
        emit(args, msg, {"notes": notes})
        return
    for keeper, base in promotions:
        os.replace(keeper, base)
    for p in sorted(removals):
        p.unlink(missing_ok=True)
    msg = (
        f"Applied {len(promotions)} promotion(s) and {len(removals)} removal(s):\n  - " + "\n  - ".join(notes)
        if notes else "No eligible full-size duplicate photos found."
    )
    emit(args, msg, {"notes": notes})


def cmd_rename_id(args: argparse.Namespace) -> None:
    db_dir, data_file, db = load_db(args.db)
    old_id = resolve_person(db, args.person)
    new_id = args.new_id.strip()
    if not SAFE_ID_RE.match(new_id):
        raise CliError(f"Invalid new ID '{new_id}'. Use letters, digits, '_' or '-' (starting with alphanumeric).")
    if new_id == old_id:
        emit(args, f"ID is already '{old_id}'.", {"oldId": old_id, "newId": new_id})
        return
    if new_id in db["people"]:
        raise CliError(f"Target ID '{new_id}' already exists.")

    person = db["people"].pop(old_id)
    person["id"] = new_id
    db["people"][new_id] = person

    for m in db["marriages"].values():
        if m["husbandId"] == old_id:
            m["husbandId"] = new_id
        if m["wifeId"] == old_id:
            m["wifeId"] = new_id
        m["children"] = [new_id if c == old_id else c for c in m.get("children", [])]

    if old_id in db["husbandWifeOrder"]:
        db["husbandWifeOrder"][new_id] = db["husbandWifeOrder"].pop(old_id)
    if old_id in db["wifeMarriageOrder"]:
        db["wifeMarriageOrder"][new_id] = db["wifeMarriageOrder"].pop(old_id)
    if old_id in db["daughterStatus"]:
        db["daughterStatus"][new_id] = db["daughterStatus"].pop(old_id)
    for br in db["branches"]:
        if br.get("rootId") == old_id:
            br["rootId"] = new_id
            if br.get("id") == f"b_{old_id}":
                br["id"] = f"b_{new_id}"

    save_db(db_dir, data_file, db, dry_run=args.dry_run)

    img_dir = db_dir / "images"
    old_img = img_dir / f"{old_id}.jpg"
    new_img = img_dir / f"{new_id}.jpg"
    img_note = ""
    if old_img.is_file():
        if new_img.exists():
            img_note = f" (WARNING: '{new_img.name}' already exists; '{old_img.name}' not overwritten)"
        elif not args.dry_run:
            os.replace(old_img, new_img)
            img_note = f" (renamed photo {old_img.name} -> {new_img.name})"
        else:
            img_note = f" (would rename photo {old_img.name} -> {new_img.name})"

    prefix = "[dry-run] Would rename" if args.dry_run else "Renamed"
    emit(args, f"{prefix} ID '{old_id}' -> '{new_id}'{img_note}.", {"oldId": old_id, "newId": new_id})


# ---------------------------------------------------------------------------
# Argument Parser & Entrypoint
# ---------------------------------------------------------------------------


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        description="Deterministic CLI for Family Tree v2 data.js (auto-backup, atomic write, validated)."
    )
    p.add_argument("--db", help="Data folder containing data.js (or <path>/db/data.js).")
    p.add_argument("--dry-run", action="store_true", help="Validate and preview without writing.")
    p.add_argument("--json", action="store_true", help="Emit JSON output.")

    sub = p.add_subparsers(dest="command", required=True)

    sp = sub.add_parser("find", help="Search people by ID, name, or nickname.")
    sp.add_argument("query")
    sp.set_defaults(func=cmd_find)

    sp = sub.add_parser("show", help="Show full details for a person.")
    sp.add_argument("person")
    sp.set_defaults(func=cmd_show)

    sp = sub.add_parser("kids", help="List children of a person in birth order.")
    sp.add_argument("parent")
    sp.add_argument("--marriage")
    sp.set_defaults(func=cmd_kids)

    sp = sub.add_parser("siblings", help="List siblings of a person in birth order.")
    sp.add_argument("person")
    sp.set_defaults(func=cmd_siblings)

    sp = sub.add_parser("path", help="Find shortest relationship path between two people.")
    sp.add_argument("origin")
    sp.add_argument("target")
    sp.set_defaults(func=cmd_path)

    sp = sub.add_parser("branches", help="List all branches and root IDs.")
    sp.set_defaults(func=cmd_branches)

    sp = sub.add_parser("stats", help="Print database summary counts.")
    sp.set_defaults(func=cmd_stats)

    sp = sub.add_parser("validate", help="Validate database against v2 schema invariants.")
    sp.set_defaults(func=cmd_validate)

    sp = sub.add_parser("repair", help="Auto-repair marriage order maps, dangling links, and missing branch entries.")
    sp.set_defaults(func=cmd_repair)

    sp = sub.add_parser("backups", help="List timestamped backups in <db>/backups/.")
    sp.set_defaults(func=cmd_backups)

    sp = sub.add_parser("restore", help="Restore the latest (or named) backup.")
    sp.add_argument("--backup")
    sp.set_defaults(func=cmd_restore)

    def add_life_flags(parser: argparse.ArgumentParser) -> None:
        parser.add_argument("--nickname")
        parser.add_argument("--birth-year")
        parser.add_argument("--death-year")
        parser.add_argument("--note")
        parser.add_argument("--deceased", action="store_true")
        parser.add_argument("--life", help="Legacy note/status alias (e.g. 'Retired' or 'Expired.2021').")
        parser.add_argument("--late", action="store_true", help="Legacy alias for --deceased.")

    sp = sub.add_parser("add-child", help="Add a single child to a parent.")
    sp.add_argument("--parent", required=True)
    sp.add_argument("--name", required=True)
    sp.add_argument("--gender", required=True)
    sp.add_argument("--marriage")
    sp.add_argument("--position", default="end")
    sp.add_argument("--spouse-name")
    add_life_flags(sp)
    sp.set_defaults(func=cmd_add_child)

    sp = sub.add_parser("add-children", help="Add multiple children with implied opposite gender.")
    sp.add_argument("--parent", required=True)
    sp.add_argument("--names", required=True)
    sp.add_argument("--boys")
    sp.add_argument("--girls")
    sp.add_argument("--default-gender")
    sp.add_argument("--marriage")
    sp.add_argument("--spouse-name")
    sp.set_defaults(func=cmd_add_children)

    sp = sub.add_parser("add-spouse", help="Add or fill a spouse for a person.")
    sp.add_argument("--person", required=True)
    sp.add_argument("--name", required=True)
    sp.add_argument("--gender")
    sp.add_argument("--year")
    sp.add_argument("--new-marriage", action="store_true", help="Always create a new marriage even if an anonymous spouse exists.")
    add_life_flags(sp)
    sp.set_defaults(func=cmd_add_spouse)

    sp = sub.add_parser("add-parent", help="Add or fill a person's father or mother.")
    sp.add_argument("--person", required=True)
    sp.add_argument("--name", required=True)
    sp.add_argument("--role", choices=["father", "mother"], required=True)
    sp.add_argument("--gender")
    add_life_flags(sp)
    sp.set_defaults(func=cmd_add_parent)

    sp = sub.add_parser("add-inlaw", help="Add an in-law relative.")
    sp.add_argument("--person", required=True)
    sp.add_argument(
        "--relation",
        choices=["mother-in-law", "father-in-law", "brother-in-law", "sister-in-law", "son-in-law", "daughter-in-law"],
        required=True,
    )
    sp.add_argument("--name", required=True)
    sp.add_argument("--marriage")
    add_life_flags(sp)
    sp.set_defaults(func=cmd_add_inlaw)

    sp = sub.add_parser("add-sibling", help="Add a sibling (auto-creates unnamed parents if missing).")
    sp.add_argument("--person", required=True)
    sp.add_argument("--name", required=True)
    sp.add_argument("--gender", required=True)
    sp.add_argument("--elder", action="store_true")
    sp.add_argument("--younger", action="store_true")
    sp.add_argument("--position")
    sp.add_argument("--spouse-name")
    add_life_flags(sp)
    sp.set_defaults(func=cmd_add_sibling)

    sp = sub.add_parser("add-aunt-uncle", help="Add an aunt or uncle (auto-creates unnamed parents/grandparents if missing).")
    sp.add_argument("--person", required=True)
    sp.add_argument("--name", required=True)
    sp.add_argument("--gender", required=True)
    sp.add_argument("--side", choices=["paternal", "maternal"])
    add_life_flags(sp)
    sp.set_defaults(func=cmd_add_aunt_uncle)

    sp = sub.add_parser("add-root", help="Add a new standalone branch root person.")
    sp.add_argument("--name", required=True)
    sp.add_argument("--gender", required=True)
    sp.add_argument("--branch-label")
    sp.add_argument("--spouse-name")
    add_life_flags(sp)
    sp.set_defaults(func=cmd_add_root)

    sp = sub.add_parser("update", help="Update a person's fields.")
    sp.add_argument("person")
    sp.add_argument("--name")
    sp.add_argument("--surname")
    sp.add_argument("--nickname")
    sp.add_argument("--clear-nickname", action="store_true")
    sp.add_argument("--birth-year")
    sp.add_argument("--death-year")
    sp.add_argument("--note")
    sp.add_argument("--clear-note", action="store_true")
    sp.add_argument("--life")
    sp.add_argument("--clear-life", action="store_true")
    sp.add_argument("--gender")
    sp.add_argument("--deceased")
    sp.add_argument("--late")
    sp.set_defaults(func=cmd_update)

    sp = sub.add_parser("mark-deceased", help="Mark a person deceased by year, date, relative date, or age.")
    sp.add_argument("person")
    grp = sp.add_mutually_exclusive_group()
    grp.add_argument("--year")
    grp.add_argument("--date")
    grp.add_argument("--relative")
    grp.add_argument("--age", type=int)
    sp.add_argument("--note")
    sp.set_defaults(func=cmd_mark_deceased)

    sp = sub.add_parser("set-status", help="Set/clear a daughter or placeholder status badge (<=10 chars).")
    sp.add_argument("--person")
    sp.add_argument("--marriage")
    sp.add_argument("--label", default="")
    sp.set_defaults(func=cmd_set_status)

    sp = sub.add_parser("set-parents", help="Move a person under a parent marriage.")
    sp.add_argument("--person", required=True)
    sp.add_argument("--parent", required=True)
    sp.add_argument("--marriage")
    sp.add_argument("--primary", action="store_true", help="Ignored in v2 (kept for compatibility).")
    sp.set_defaults(func=cmd_set_parents)

    sp = sub.add_parser("remove", help="Remove a person safely.")
    sp.add_argument("person")
    sp.add_argument("--force", action="store_true")
    sp.set_defaults(func=cmd_remove)

    sp = sub.add_parser("set-kids-order", help="Set exact birth order of a parent marriage's children.")
    sp.add_argument("--parent", required=True)
    sp.add_argument("--order", required=True)
    sp.add_argument("--marriage")
    sp.add_argument("--strict", action="store_true")
    sp.set_defaults(func=cmd_set_kids_order)

    sp = sub.add_parser("place-kid", help="Move one child relative to siblings.")
    sp.add_argument("--person")
    sp.add_argument("--elder")
    sp.add_argument("--younger")
    sp.add_argument("--before")
    sp.add_argument("--after")
    sp.add_argument("--first", action="store_true")
    sp.add_argument("--last", action="store_true")
    sp.add_argument("--index", type=int)
    sp.set_defaults(func=cmd_place_kid)

    sp = sub.add_parser("swap-kids", help="Swap two siblings in birth order.")
    sp.add_argument("--a", required=True)
    sp.add_argument("--b", required=True)
    sp.set_defaults(func=cmd_swap_kids)

    sp = sub.add_parser("reverse-kids", help="Reverse children birth order.")
    sp.add_argument("--parent", required=True)
    sp.add_argument("--marriage")
    sp.set_defaults(func=cmd_reverse_kids)

    sp = sub.add_parser("reorder-marriages", help="Reorder serial marriages for a person.")
    sp.add_argument("--person", required=True)
    sp.add_argument("--order", required=True)
    sp.set_defaults(func=cmd_reorder_marriages)

    sp = sub.add_parser("rename-branch", help="Rename a branch label.")
    sp.add_argument("--branch", required=True)
    sp.add_argument("--label", required=True)
    sp.set_defaults(func=cmd_rename_branch)

    sp = sub.add_parser("set-branch-gen", help="Pin a branch root generation (or 'auto').")
    sp.add_argument("--branch", required=True)
    sp.add_argument("--pinned-gen", required=True)
    sp.set_defaults(func=cmd_set_branch_gen)

    sp = sub.add_parser("check-photos", help="Audit missing and orphaned JPG portraits.")
    sp.set_defaults(func=cmd_check_photos)

    sp = sub.add_parser("add-photo", help="Import and resize a JPG portrait (max 480px wide).")
    sp.add_argument("--person", required=True)
    sp.add_argument("--file", required=True)
    sp.add_argument("--overwrite", action="store_true")
    sp.set_defaults(func=cmd_add_photo)

    sp = sub.add_parser("resize-photos", help="Resize oversized JPG photos in place to max 480px wide.")
    sp.set_defaults(func=cmd_resize_photos)

    sp = sub.add_parser("cleanup-photo-duplicates", help="Clean up verified numbered full-size duplicate JPGs.")
    sp.set_defaults(func=cmd_cleanup_photo_duplicates)

    sp = sub.add_parser("rename-id", help="Rename a person ID across all v2 tables and portrait filename.")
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
