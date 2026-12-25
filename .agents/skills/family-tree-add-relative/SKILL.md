---
name: family-tree-add-relative
description: >-
  Add people to the Family Tree (v2 schema) by relationship: son, daughter,
  multiple children with implied opposite gender, spouse, parent, in-laws
  (mother-in-law, father-in-law, brother-in-law, sister-in-law, son-in-law,
  daughter-in-law), sibling (auto-creates anonymous parents if missing),
  aunt/uncle (auto-creates anonymous grandparents if missing), or standalone root.
---

# Add Relatives (v2 CLI)

Always run via `.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py` (never edit `data.js` directly).

## Common Optional Flags (supported on all `add-*` commands)

`--nickname "..."`, `--birth-year "1990"`, `--death-year "2021"`, `--note "..."`, `--deceased` (legacy aliases `--life` and `--late` also work).

If a parent/person has multiple marriages, exit code is `2` with `--marriage <id>` choices — pick the right one and re-run.

## Prompt → Command Cheat Sheet

### 1. Single child — *"X has a son named Q"* / *"X has a daughter named Q"*
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py add-child --parent "X" --name "Q" --gender male
```
- `--gender male` (or `M`) for son/boy/man; `--gender female` (or `F`) for daughter/girl/woman.
- Optional: `--position start|end|before:<id>|after:<id>`, `--spouse-name "..."`, `--marriage <id>`.
- If `X` is unmarried, an anonymous opposite-gender spouse placeholder is created automatically to satisfy the v2 marriage invariant.

### 2. Multiple children with implied gender — *"Y has Q, P, S and P is a boy"*
Only boys are named → **the rest are automatically girls**:
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py add-children --parent "Y" --names "Q,P,S" --boys "P"
```
Result: `Q` = F, `P` = M, `S` = F.

Only girls are named → **the rest are automatically boys**:
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py add-children --parent "Y" --names "Q,P,S" --girls "Q"
```
All same gender:
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py add-children --parent "Y" --names "A,B" --default-gender female
```

### 3. Spouse — *"X is married to Y"* / *"X's wife is Y"*
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py add-spouse --person "X" --name "Y"
```
- Automatically fills an existing anonymous spouse placeholder in place unless `--new-marriage` is passed (for remarriages / serial monogamy).
- Optional: `--year "2018"`, `--gender` (auto-flipped from `X`).

### 4. Parent — *"X's father is F"* / *"X's mother is M"*
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py add-parent --person "X" --name "F" --role father
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py add-parent --person "X" --name "M" --role mother
```
Automatically fills an anonymous placeholder parent in place or creates the missing parent marriage.

### 5. In-law — *"K's mother-in-law name is R"*
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py add-inlaw --person "K" --relation mother-in-law --name "R"
```
Supported `--relation` values: `mother-in-law`, `father-in-law`, `brother-in-law`, `sister-in-law`, `son-in-law`, `daughter-in-law`. Add `--marriage <id>` if `K` has multiple marriages.

### 6. Sibling (no known parents OK!) — *"T has a sister called Q"*
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py add-sibling --person "T" --name "Q" --gender female
```
- Creates anonymous parents (`name: ""`) automatically if `T` has none yet, preserving branch placement (or creating `"Unknown Branch"`).
- Use `--elder` (before `T`), `--younger` (after `T`), or `--spouse-name "..."`.

### 7. Aunt or Uncle (no known grandparents OK!) — *"B has an aunt called Q"*
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py add-aunt-uncle --person "B" --name "Q" --gender female
```
- `--gender male` for uncle. Optional `--side paternal|maternal`.

### 8. Standalone Branch Root
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py add-root --name "Arthur Bennett" --gender male --spouse-name "Clara Bennett" --branch-label "Bennett Branch"
```

## Verify
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py show "Q"
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py validate
```
