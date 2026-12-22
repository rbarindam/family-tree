# Family Tree — Agent Guide

Never hand-edit `db/data.js`. Always run the Python CLI using `.venv/bin/python` (fallback `python3`):

```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py <command> [args]
```

Every write automatically validates the database, creates a backup in `<db>/backups/`, and writes atomically. Branch labels are read from `FAMILY_DB.branches`; the CLI only infers or updates them while adding branch/parent data.

## Pick the Right Skill

| Task / Example Prompt | Skill |
| --- | --- |
| *"x has a son named q"*, *"y has q, p, s and p is a boy"*, *"K's mother-in-law is R"*, *"T has a sister Q"*, *"B has an aunt Q"*, *"X married Y"* | [family-tree-add-relative](.agents/skills/family-tree-add-relative/SKILL.md) |
| *"T died in 2021"*, *"G died yesterday"*, *"T's surname is Carter"*, *"change nickname"*, *"remove X"* | [family-tree-update-person](.agents/skills/family-tree-update-person/SKILL.md) |
| *"T's kids are in sequence R B H K"*, *"B is elder than H"*, *"swap B and K"* | [family-tree-order-children](.agents/skills/family-tree-order-children/SKILL.md) |
| *"find X"*, *"how are A and B related?"*, *"show siblings"*, *"validate"*, *"fix broken links"* | [family-tree-validate-and-query](.agents/skills/family-tree-validate-and-query/SKILL.md) |
| *"check missing photos"*, *"add photo for X"*, *"rename ID"* | [family-tree-manage-photos](.agents/skills/family-tree-manage-photos/SKILL.md) |
| *"resize photos"*, *"reduce oversized portraits"* | [family-tree-resize-photos](.agents/skills/family-tree-resize-photos/SKILL.md) |
| *"clean up original-size duplicate photos"* | [family-tree-cleanup-photo-duplicates](.agents/skills/family-tree-cleanup-photo-duplicates/SKILL.md) |
| *"start server"*, *"open demo data"*, *"refresh docs screenshots"* | [family-tree-server-and-demo](.agents/skills/family-tree-server-and-demo/SKILL.md) |
| Database rules, `--db`, `--dry-run`, `--json`, backups & restore | [family-tree-core](.agents/skills/family-tree-core/SKILL.md) |

## Quick Golden Rules

1. If a command exits with code `2` showing multiple matches, pick the exact `id=...` and re-run.
2. Add `--dry-run` before the subcommand to preview changes without saving.
3. Add `--db docs/demo/db` when working on sample demo data instead of `./db`.
4. To undo the last change, run `restore`.
5. Keep all personal family data outside Git (`db/` is gitignored and linked to your private folder).
