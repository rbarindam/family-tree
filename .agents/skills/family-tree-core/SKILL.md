---
name: family-tree-core
description: >-
  Core rules, v2 CLI usage, backups, restore, and database path resolution for
  modifying Family Tree data safely. Activate whenever editing or inspecting
  data.js, configuring --db, previewing with --dry-run, or restoring a backup.
---

# Family Tree Core CLI (v2 Schema)

**Never edit `data.js` manually.** Run the deterministic CLI helper (reuses `server.py` validation and atomic writes):

```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py [global flags] <command> [args]
```

If `.venv/bin/python` does not exist, replace it with `python3`.

## Global Flags (put BEFORE the subcommand)

| Flag | Purpose |
| --- | --- |
| `--db <path>` | Data folder containing `data.js` (or `<path>/db/data.js`). Defaults to `FAMILY_TREE_DB`, then `./db`. |
| `--dry-run` | Run all v2 validation and print the exact result without modifying `data.js` or images. |
| `--json` | Emit structured JSON output instead of plain text. |

## v2 Schema Rules

- `version`: `2`
- `people`: map of `{ id, name, nickname, gender ("M"|"F"), birthYear, deathYear, deceased, note }`
- `marriages`: map of `{ id, husbandId, wifeId, year, children, placeholderStatus }`
- `husbandWifeOrder` / `wifeMarriageOrder`: ordered marriage ID lists per person
- `daughterStatus`: optional map of person ID → short status badge (≤ 10 chars)
- `branches`: array of `{ id, rootId, label, pinnedGen }`
- Anonymous placeholder people use `name: ""` (not `"Unknown"`).
- Every child belongs to **exactly one** marriage (`no child without a spouse` — the CLI auto-creates an anonymous opposite-gender spouse when needed).

## Safety Guarantees

- **Automatic backups**: Every write saves a timestamped copy to `<db_dir>/backups/` (keeps latest 50).
- **Atomic writes**: Saves via temp file + `fsync` + `os.replace` + SHA-256 readback verification.
- **Validation gate**: Runs `server.validate_v2_db` and refuses to save invalid IDs, gender mismatches, duplicate links, or parent-child cycles.
- **Disambiguation**: Exit code `2` prints exact `id=...` candidates (or `--marriage <id>` options when a person has multiple marriages). Always re-run using the exact ID.
- **Legacy migration**: If pointed at a v1 `data.js`, run `.venv/bin/python scripts/migrate_v2.py <path/to/data.js>` first.

## Backups & Undo

```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py backups
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py restore
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py restore --backup data-20261226-103000-000000.js
```

## Script Reference

- [family_tree_cli.py](./scripts/family_tree_cli.py)
