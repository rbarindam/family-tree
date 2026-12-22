---
name: family-tree-server-and-demo
description: >-
  Start the local Family Tree mini server on localhost, launch the app with
  private data or the fictional demo dataset in docs/demo/db, or check server
  health. Use when asked to run, preview, open, or test the app or demo data.
---

# Local Mini Server & Demo Data

## Launch Your Personal Family Tree
Double-click `Start-Family-Tree.command` in Finder, or run:
```bash
./Start-Family-Tree.command
```
It starts `server.py`, waits until `http://localhost:8765/api/health` is ready, and opens `http://localhost:8765/` in your default browser.

## Point the Server at Any Data Folder
```bash
.venv/bin/python server.py --db "/path/to/Family Tree" --open
```

## Preview the Fictional Demo Dataset
```bash
.venv/bin/python server.py --db docs/demo/db --open
```
To test CLI edits safely against demo data, pass `--db docs/demo/db` before the subcommand:
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py --db docs/demo/db --dry-run stats
```

## Check Server Health
```bash
curl http://localhost:8765/api/health
```
Returns `{"app": "family-tree", "ok": true, "dbConfigured": ..., "dbHasImages": ..., "dbId": "..."}`.
