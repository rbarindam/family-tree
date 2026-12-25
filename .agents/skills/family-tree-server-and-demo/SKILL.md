---
name: family-tree-server-and-demo
description: >-
  Start the local Family Tree mini server on localhost, launch the app with
  private data or the fictional demo dataset in docs/demo/db, migrate legacy
  v1 databases, or check server health. Use when asked to run, preview, open,
  or test the app or demo data.
---

# Local Mini Server & Demo Data

## Launch Your Personal Family Tree
Double-click `Start-Family-Tree.command` in Finder, or run:
```bash
./Start-Family-Tree.command
```
It starts `server.py`, waits until `http://localhost:8765/api/health` is ready, and opens `http://localhost:8765/` in your default browser.

## Point the Server at Any Data Folder (with optional verified sync)
```bash
.venv/bin/python server.py --db "/path/to/Family Tree" --open
.venv/bin/python server.py --db "/path/to/local/db" --sync-to "/path/to/iCloud/Family Tree" --open
```

## Preview the Fictional Demo Dataset
```bash
.venv/bin/python server.py --db docs/demo/db --port 8766 --open
```
(Use `--port 8766` if port `8765` is already serving your private database.)

To test CLI edits safely against demo data without modifying anything, put `--db docs/demo/db --dry-run` before the subcommand:
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py --db docs/demo/db --dry-run stats
```

## Migrate a Legacy v1 Database to v2
```bash
.venv/bin/python scripts/migrate_v2.py --dry-run "/path/to/data.js"
.venv/bin/python scripts/migrate_v2.py "/path/to/data.js"
```

## Check Server Health
```bash
curl http://localhost:8765/api/health
```
Returns `{"app": "family-tree", "ok": true, "dbConfigured": ..., "dbHasImages": ..., "dbId": "..."}`.
