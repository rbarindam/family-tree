---
name: family-tree-core
description: >-
  Core rules, CLI usage, backups, restore, and database path resolution for
  modifying Family Tree data safely. Activate whenever editing or inspecting
  data.js, configuring --db, previewing with --dry-run, or restoring a backup.
---

# Family Tree Core CLI

**Never edit `data.js` manually.** Run the deterministic CLI helper:

```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py [global flags] <command> [args]
```

If `.venv/bin/python` does not exist, replace it with `python3`.

## Global Flags (put BEFORE the subcommand)

| Flag | Purpose |
| --- | --- |
| `--db <path>` | Data folder containing `data.js` (or `<path>/db/data.js`). Defaults to `FAMILY_TREE_DB`, then `./db`. |
| `--dry-run` | Run all validation and print the exact result without modifying `data.js`. |
| `--json` | Emit structured JSON output instead of plain text. |

## Safety Guarantees

- **Automatic backups**: Every write saves a timestamped copy to `<db_dir>/backups/` (keeps the latest 30).
- **Atomic writes**: Saves via temp file + `os.replace` so `data.js` is never half-written.
- **Validation gate**: Refuses to save duplicate IDs, dangling links, malformed records, or cycles.
- **Disambiguation**: If a name matches multiple people, exit code is `2` and all candidates print with `id=...`. Always re-run using the exact `id`.
- **Photo sizing**: Imported and bulk-resized JPG photos are capped at 480 pixels wide using macOS `sips`; bulk resize supports `--dry-run`.
- **Photo duplicate cleanup**: `cleanup-photo-duplicates` previews with `--dry-run` and removes only verified numbered full-size JPG duplicates when a matching copy at most 480 pixels wide exists. Deletions are permanent.

## Backups & Undo

List backups:
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py backups
```

Undo the most recent change:
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py restore
```

Restore a specific backup file:
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py restore --backup data-20261222-103000-000000.js
```

## Virtual Unnamed Parents & Branch Names

When a sibling or aunt/uncle is added for someone with no parents yet, the CLI creates a virtual couple card (`name: "Unknown"` / `"Unknown"`). A new virtual-parent branch starts as `"Unknown Branch"`; descendant surnames do not establish the unknown parents' surname.

Existing branch labels in `FAMILY_DB.branches` are authoritative. The CLI infers or updates a label only while adding branch/parent data; changing a person's surname does not recalculate an existing branch label.

## Script Reference

- [family_tree_cli.py](./scripts/family_tree_cli.py)
