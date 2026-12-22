---
name: family-tree-manage-photos
description: >-
  Audit, add, or rename portrait JPG photos matching person IDs in the Family
  Tree database images directory. Use when asked about missing photos, unused
  image files, attaching a portrait, or renaming a person ID safely.
---

# Manage Family Tree Photos & IDs

Portraits live in `<db_dir>/images/<person_id>.jpg`. People without a photo automatically display vibrant color-coded initials.

## Check Missing & Orphaned Photos
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py check-photos
```

## Add or Replace a Person's Photo
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py add-photo --person "Clara" --file "/path/to/photo.jpg"
```
Add `--overwrite` to replace an existing photo.

## Rename a Person ID (updates references + photo filename together)
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py rename-id --person "old_id" --new-id "new_id"
```
This atomically updates `people`, `parent`, `kids`, `branches`, `primaryParents`, and renames `images/<old_id>.jpg` to `images/<new_id>.jpg` if present.
