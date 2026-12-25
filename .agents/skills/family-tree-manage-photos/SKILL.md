---
name: family-tree-manage-photos
description: >-
  Audit, add, resize, deduplicate, or rename portrait JPG photos matching
  person IDs in the Family Tree (v2 schema) images directory. Use when asked
  about missing photos, unused image files, attaching or resizing portraits,
  cleaning up full-size duplicates, or renaming a person ID safely.
---

# Manage Family Tree Photos & IDs (v2 CLI)

Portraits live in `<db_dir>/images/<person_id>.jpg` (auto-capped at 480 px wide). People without a photo display color-coded initials.

## Check Missing & Orphaned Photos
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py check-photos
```

## Add or Replace a Person's Photo
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py add-photo --person "Clara" --file "/path/to/photo.jpg"
```
Automatically resizes images wider than 480 px wide using the same helper as `server.py`. Add `--overwrite` to replace an existing photo.

## Bulk-Resize Oversized Photos
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py --dry-run resize-photos
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py resize-photos
```

## Clean Up Numbered Full-Size Duplicate Photos
Always preview with `--dry-run` first (deletions are permanent):
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py --dry-run cleanup-photo-duplicates
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py cleanup-photo-duplicates
```

## Rename a Person ID (updates all v2 tables + portrait filename)
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py rename-id --person "old_id" --new-id "new_id"
```
Atomically updates `people`, `marriages`, `husbandWifeOrder`, `wifeMarriageOrder`, `daughterStatus`, `branches`, and renames `images/<old_id>.jpg` → `images/<new_id>.jpg` if present.
