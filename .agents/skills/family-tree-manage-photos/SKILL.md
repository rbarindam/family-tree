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
Photos wider than 480 pixels are automatically resized to 480 pixels wide,
preserving their aspect ratio. Add `--overwrite` to replace an existing photo.

To resize existing oversized photos in bulk, use the
[`family-tree-resize-photos`](../family-tree-resize-photos/SKILL.md) skill.
To remove full-size duplicate copies only when a matching resized copy exists,
use [`family-tree-cleanup-photo-duplicates`](../family-tree-cleanup-photo-duplicates/SKILL.md).

## Rename a Person ID (updates references + photo filename together)
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py rename-id --person "old_id" --new-id "new_id"
```
This atomically updates `people`, `parent`, `kids`, `branches`, `primaryParents`, and renames `images/<old_id>.jpg` to `images/<new_id>.jpg` if present.
