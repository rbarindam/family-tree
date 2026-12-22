---
name: family-tree-update-person
description: >-
  Update an existing person's details in the Family Tree: mark deceased by year,
  exact date, relative date (today, yesterday, N days ago, last year), or age;
  rename or update surname; change
  nickname, life note, or gender; move a person to different parents; or remove
  a person safely.
---

# Update or Remove a Person

Always run via `.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py` (never edit `data.js` directly).

## Prompt → Command Cheat Sheet

### 1. Deceased in a year — *"T died in 2021"*
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py mark-deceased "T" --year 2021
```
Sets `late: true` and `life: "Expired.2021"` (preserving any existing non-expiry life note such as `"Retired"`).

### 2. Deceased with a relative date — *"G died yesterday"*
**Never calculate the date yourself.** Pass `--relative`:
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py mark-deceased "G" --relative yesterday
```
Supported `--relative` expressions: `today`, `yesterday`, `day before yesterday`, `N days ago`, `N weeks ago`, `last month`, `last year`.

### 3. Deceased on an exact date or at an age
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py mark-deceased "G" --date 2026-12-21
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py mark-deceased "G" --age 82
```

### 4. Set or update surname — *"T's surname is Carter"*
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py update "T" --surname "Carter"
```
Changing a person's surname does not recalculate an existing branch label. To rename a branch, use the `rename-branch` command in the validate-and-query skill.

### 5. Update name, nickname, life note, gender, or living status
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py update "T" --name "Thomas Carter"
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py update "T" --nickname "Tom"
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py update "T" --life "Retired"
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py update "T" --clear-nickname
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py update "T" --clear-life
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py update "T" --gender female
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py update "T" --late false
```

### 6. Re-parent / move a person under different parents
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py set-parents --person "P" --parent "NewParent" --primary
```

### 7. Set which parent anchors a married couple in the tree layout
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py set-primary-parent --person "P" --parent "FatherOrMother"
```

### 8. Remove a person
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py remove "P"
```
Add `--force` only if the user explicitly confirms removing a person who has children or a spouse.

## Verification Step

Check the updated record:
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py show "T"
```
To check the branch label:
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py branches
```
