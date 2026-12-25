# Family Tree — Agent Guide

Never hand-edit `db/data.js`. Always run the v2 Python CLI using `.venv/bin/python` (fallback `python3`):

```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py <command> [args]
```

Every write automatically validates against `server.py`'s `validate_v2_db`, creates a timestamped backup in `<db>/backups/` (keeps latest 50), and writes atomically with SHA-256 readback verification.

## Schema (v2 Individual Graph)

`data.js` holds `const FAMILY_DB = { version: 2, imageDir, useImages, branches, people, marriages, husbandWifeOrder, wifeMarriageOrder, daughterStatus }`.
- People use `gender: "M"|"F"`, `deceased: true|false`, `birthYear`, `deathYear`, `note` (anonymous placeholders use `name: ""`).
- Every child belongs to exactly one marriage's `children` array (`husbandId` + `wifeId`).
- Legacy v1 files can be migrated once with `.venv/bin/python scripts/migrate_v2.py <path/to/data.js>`.

## Pick the Right Skill

| Task / Example Prompt | Skill |
| --- | --- |
| *"x has a son named q"*, *"y has q, p, s and p is a boy"*, *"K's mother-in-law is R"*, *"T has a sister Q"*, *"B has an aunt Q"*, *"X married Y"* | [family-tree-add-relative](.agents/skills/family-tree-add-relative/SKILL.md) |
| *"T died in 2021"*, *"G died yesterday"*, *"T's surname is Carter"*, *"change nickname/note"*, *"set badge"*, *"remove X"* | [family-tree-update-person](.agents/skills/family-tree-update-person/SKILL.md) |
| *"T's kids are in sequence R B H K"*, *"B is elder than H"*, *"swap B and K"*, *"reorder marriages"* | [family-tree-order-children](.agents/skills/family-tree-order-children/SKILL.md) |
| *"find X"*, *"how are A and B related?"*, *"show siblings"*, *"validate"*, *"fix broken links"*, *"rename branch"*, *"pin gen"* | [family-tree-validate-and-query](.agents/skills/family-tree-validate-and-query/SKILL.md) |
| *"check missing photos"*, *"add photo for X"*, *"resize oversized portraits"*, *"clean up duplicate photos"*, *"rename ID"* | [family-tree-manage-photos](.agents/skills/family-tree-manage-photos/SKILL.md) |
| *"start server"*, *"open demo data"*, *"check server health"* | [family-tree-server-and-demo](.agents/skills/family-tree-server-and-demo/SKILL.md) |
| Database rules, `--db`, `--dry-run`, `--json`, backups & restore | [family-tree-core](.agents/skills/family-tree-core/SKILL.md) |

## Quick Golden Rules

1. If a command exits with code `2` showing multiple matches (people or marriages), pick the exact `id=...` or `--marriage <id>` and re-run.
2. Put `--dry-run`, `--json`, or `--db <path>` **before** the subcommand.
3. Add `--db docs/demo/db` when testing on fictional demo data instead of `./db`.
4. To undo the last change, run `restore`.
5. Keep all personal family data outside Git (`db/` is gitignored).
