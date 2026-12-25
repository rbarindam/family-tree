---
name: family-tree-update-person
description: >-
  Update an existing person's details in the Family Tree (v2 schema): mark
  deceased by year, exact date, relative date (today, yesterday, N days ago,
  last year), or age; rename or update surname; change nickname, birthYear,
  deathYear, note, status badge, or gender; move to different parents; or
  remove safely.
---

# Update or Remove a Person (v2 CLI)

Always run via `.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py` (never edit `data.js` directly).

## Prompt → Command Cheat Sheet

### 1. Deceased in a year — *"T died in 2021"*
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py mark-deceased "T" --year 2021
```
Sets `deceased: true` and `deathYear: "2021"` while preserving existing `note`.

### 2. Deceased with a relative date — *"G died yesterday"*
**Never calculate the date yourself.** Pass `--relative`:
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py mark-deceased "G" --relative yesterday
```
Supported: `today`, `yesterday`, `day before yesterday`, `N days ago`, `N weeks ago`, `last month`, `last year`.

### 3. Deceased on an exact date or at an age
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py mark-deceased "G" --date 2026-12-21
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py mark-deceased "G" --age 82
```

### 4. Set or update surname — *"T's surname is Carter"*
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py update "T" --surname "Carter"
```
Does not rename existing branches. To rename a branch label, use `rename-branch`.

### 5. Update name, nickname, years, note, gender, or living status
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py update "T" --name "Thomas Carter"
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py update "T" --nickname "Tom"
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py update "T" --birth-year "1955"
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py update "T" --note "Retired"
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py update "T" --clear-nickname
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py update "T" --clear-note
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py update "T" --gender female
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py update "T" --deceased false
```
(Legacy flags `--life`, `--clear-life`, and `--late` are accepted as aliases.)
Note: gender cannot be changed for a person already in a marriage; remove/recreate the marriage or edit in the app UI.

### 6. Set a daughter or marriage placeholder status badge (max 10 chars)
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py set-status --person "P" --label "Moved"
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py set-status --marriage "m_id" --label "Divorced"
```
Pass `--label ""` to clear the badge.

### 7. Move a person under different parents
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py set-parents --person "P" --parent "NewParent"
```
Add `--marriage <id>` if `NewParent` has multiple marriages.

### 8. Remove a person
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py remove "P"
```
Add `--force` only if the user explicitly confirms removing someone who has a spouse or children.

## Verify
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py show "T"
```
