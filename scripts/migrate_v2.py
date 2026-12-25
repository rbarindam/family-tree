#!/usr/bin/env python3
"""Migrate legacy Family Tree v1 data.js (couple-unit schema) to v2 individual graph schema.

Creates a timestamped backup in <db>/backups/ before overwriting data.js atomically.
Preserves all person IDs so existing <db>/images/<id>.jpg portraits remain matched.
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
from datetime import datetime
from pathlib import Path
from typing import Any

# Allow importing server validation & atomic writer
APP_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(APP_ROOT))
from server import atomic_write_bytes, format_data_js, validate_v2_db  # noqa: E402


def load_legacy_db(data_file: Path) -> dict[str, Any]:
    """Load legacy JS object-literal data.js using node (handles unquoted keys/comments)."""
    script = (
        "const fs = require('fs');"
        "const src = fs.readFileSync(process.argv[1], 'utf8');"
        "const db = new Function(src + '; return FAMILY_DB;')();"
        "process.stdout.write(JSON.stringify(db));"
    )
    out = subprocess.check_output(["node", "-e", script, str(data_file)])
    return json.loads(out.decode("utf-8"))


def parse_life(life_raw: str | None, late_flag: bool) -> tuple[bool, str, str]:
    """Convert legacy (life, late) into (deceased, deathYear, note)."""
    deceased = bool(late_flag)
    death_year = ""
    note_parts: list[str] = []

    if life_raw:
        text = str(life_raw).strip()
        # Handle "Expired.1991", "Expired.18yo", or "..., Expired"
        exp_match = re.search(r"Expired\.([A-Za-z0-9]+)", text, flags=re.IGNORECASE)
        if exp_match:
            deceased = True
            death_year = exp_match.group(1)
            text = re.sub(r"Expired\.[A-Za-z0-9]+", "", text, flags=re.IGNORECASE).strip(" ,;")
        elif re.search(r"\bExpired\b", text, flags=re.IGNORECASE):
            deceased = True
            text = re.sub(r"\bExpired\b", "", text, flags=re.IGNORECASE).strip(" ,;")

        for part in [p.strip() for p in text.split(",")]:
            if not part:
                continue
            # Drop pure legacy "Married" status since marriage is structurally represented
            if part.lower() == "married":
                continue
            note_parts.append(part)

    return deceased, death_year, ", ".join(note_parts)


def clean_name(raw_name: str | None) -> str:
    if not raw_name:
        return ""
    s = str(raw_name).strip()
    if s.lower() == "unknown":
        return ""
    return s


def make_person_record(raw: dict[str, Any], gender: str) -> dict[str, Any]:
    deceased, death_year, note = parse_life(raw.get("life"), bool(raw.get("late")))
    rec: dict[str, Any] = {
        "id": str(raw["id"]),
        "name": clean_name(raw.get("name")),
        "nickname": str(raw.get("nickname") or "").strip(),
        "gender": gender,
        "birthYear": "",
        "deathYear": death_year,
        "deceased": deceased,
        "note": note,
    }
    return rec


def convert_v1_to_v2(legacy: dict[str, Any]) -> dict[str, Any]:
    if legacy.get("version") == 2 and isinstance(legacy.get("people"), dict):
        return legacy

    people: dict[str, dict[str, Any]] = {}
    marriages: dict[str, dict[str, Any]] = {}
    husband_wife_order: dict[str, list[str]] = {}
    wife_marriage_order: dict[str, list[str]] = {}
    daughter_status: dict[str, str] = {}

    legacy_units = legacy.get("people") or []
    unit_to_marriage: dict[str, str] = {}
    unit_gender: dict[str, str] = {}

    # Pass 1: create individual person records + marriages
    for unit in legacy_units:
        raw_g = unit.get("gender")
        primary_g = "F" if raw_g == "Female" else "M"
        spouse_g = "F" if primary_g == "M" else "M"

        p = make_person_record(unit, primary_g)
        people[p["id"]] = p
        unit_gender[p["id"]] = primary_g

        kids = list(unit.get("kids") or [])
        raw_spouse = unit.get("spouse")
        if raw_spouse:
            s = make_person_record(raw_spouse, spouse_g)
            people[s["id"]] = s
            hid = p["id"] if primary_g == "M" else s["id"]
            wid = s["id"] if primary_g == "M" else p["id"]
            mid = f"m_{hid}_{wid}"
            marriages[mid] = {
                "id": mid,
                "husbandId": hid,
                "wifeId": wid,
                "year": "",
                "children": kids,
                "placeholderStatus": "",
            }
            husband_wife_order.setdefault(hid, []).append(mid)
            wife_marriage_order.setdefault(wid, []).append(mid)
            unit_to_marriage[p["id"]] = mid
        elif kids:
            # Maintain invariant "no child without a spouse"
            auto_id = f"anon_spouse_{p['id']}"
            people[auto_id] = {
                "id": auto_id,
                "name": "",
                "nickname": "",
                "gender": spouse_g,
                "birthYear": "",
                "deathYear": "",
                "deceased": False,
                "note": "",
            }
            hid = p["id"] if primary_g == "M" else auto_id
            wid = auto_id if primary_g == "M" else p["id"]
            mid = f"m_{hid}_{wid}"
            marriages[mid] = {
                "id": mid,
                "husbandId": hid,
                "wifeId": wid,
                "year": "",
                "children": kids,
                "placeholderStatus": "",
            }
            husband_wife_order.setdefault(hid, []).append(mid)
            wife_marriage_order.setdefault(wid, []).append(mid)
            unit_to_marriage[p["id"]] = mid

    # Ensure every parent reference exists in its parent marriage's children list
    child_has_parent: dict[str, str] = {}
    for mid, m in marriages.items():
        # Filter out any dangling IDs just in case
        m["children"] = [cid for cid in m["children"] if cid in people]
        for cid in m["children"]:
            child_has_parent[cid] = mid

    for unit in legacy_units:
        for obj in ([unit] + ([unit["spouse"]] if unit.get("spouse") else [])):
            pid = obj["id"]
            parent_unit_id = obj.get("parent")
            if not parent_unit_id or pid in child_has_parent:
                continue
            parent_mid = unit_to_marriage.get(parent_unit_id)
            if parent_mid and parent_mid in marriages:
                marriages[parent_mid]["children"].append(pid)
                child_has_parent[pid] = parent_mid

    # Pass 2: build branches array keeping exact legacy root order & labels
    branches: list[dict[str, Any]] = []
    seen_roots: set[str] = set()
    for br in legacy.get("branches") or []:
        rid = br.get("rootId")
        if rid and rid in people and rid not in seen_roots:
            branches.append({
                "id": f"b_{rid}",
                "rootId": rid,
                "label": str(br.get("label") or "New Branch"),
                "pinnedGen": None,
            })
            seen_roots.add(rid)

    # Add any unparented, unmarried roots not listed in legacy branches
    def suggest_branch_label(person: dict[str, Any]) -> str:
        name = (person.get("name") or "").strip()
        parts = name.split()
        if len(parts) >= 2:
            return f"{parts[-1]} Branch"
        return "New Branch"

    for pid, p in people.items():
        if pid in seen_roots:
            continue
        if pid in child_has_parent:
            continue
        if p["gender"] == "F" and wife_marriage_order.get(pid):
            continue
        if p["gender"] == "M" and husband_wife_order.get(pid):
            # A married man with no parents is a branch head
            branches.append({
                "id": f"b_{pid}",
                "rootId": pid,
                "label": suggest_branch_label(p),
                "pinnedGen": None,
            })
            seen_roots.add(pid)
        elif not husband_wife_order.get(pid) and not wife_marriage_order.get(pid):
            branches.append({
                "id": f"b_{pid}",
                "rootId": pid,
                "label": suggest_branch_label(p),
                "pinnedGen": None,
            })
            seen_roots.add(pid)

    v2: dict[str, Any] = {
        "version": 2,
        "imageDir": legacy.get("imageDir", "db/images"),
        "useImages": legacy.get("useImages", True),
        "branches": branches,
        "people": people,
        "marriages": marriages,
        "husbandWifeOrder": husband_wife_order,
        "wifeMarriageOrder": wife_marriage_order,
        "daughterStatus": daughter_status,
    }
    return v2


def migrate_file(data_file: Path, dry_run: bool = False) -> None:
    if not data_file.is_file():
        raise FileNotFoundError(f"File not found: {data_file}")

    legacy = load_legacy_db(data_file)
    if legacy.get("version") == 2 and isinstance(legacy.get("people"), dict):
        print(f"Already v2: {data_file}")
        errors = validate_v2_db(legacy)
        if errors:
            raise ValueError(f"Validation failed: {errors}")
        return

    v2 = convert_v1_to_v2(legacy)
    errors = validate_v2_db(v2)
    if errors:
        raise ValueError("Migration validation failed:\n  - " + "\n  - ".join(errors))

    anon_count = sum(1 for p in v2["people"].values() if not p["name"] and not p["nickname"])
    dead_count = sum(1 for p in v2["people"].values() if p["deceased"])
    print(
        f"{'[DRY RUN] ' if dry_run else ''}Migrated {data_file}: "
        f"{len(v2['people'])} people, {len(v2['marriages'])} marriages, "
        f"{len(v2['branches'])} branches, {anon_count} anonymous, {dead_count} deceased."
    )
    if dry_run:
        return

    backups_dir = data_file.parent / "backups"
    backups_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S-%f")
    backup_path = backups_dir / f"data-{stamp}-v1-pre-migrate.js"
    shutil.copy2(data_file, backup_path)
    print(f"  Backup saved: {backup_path}")

    atomic_write_bytes(data_file, format_data_js(v2).encode("utf-8"))
    print(f"  Wrote v2: {data_file}")


def main() -> int:
    parser = argparse.ArgumentParser(description="Migrate legacy Family Tree data.js to v2 schema.")
    parser.add_argument("paths", nargs="+", help="Path(s) to data.js files.")
    parser.add_argument("--dry-run", action="store_true", help="Validate and report without modifying files.")
    args = parser.parse_args()

    for raw in args.paths:
        migrate_file(Path(raw), dry_run=args.dry_run)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
