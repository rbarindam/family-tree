---
name: family-tree-add-relative
description: >-
  Add people to the Family Tree by relationship: son, daughter, multiple children
  with implied opposite gender, spouse, parent, in-laws (mother-in-law,
  father-in-law, brother-in-law, sister-in-law, son-in-law, daughter-in-law),
  sibling (auto-creates virtual unnamed parents if missing), aunt/uncle
  (auto-creates virtual unnamed grandparents if missing), or standalone root.
---

# Add Relatives

Always run via `.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py` (never edit `data.js` directly).

## Prompt → Command Cheat Sheet

### 1. Single child — *"X has a son named Q"* / *"X has a daughter named Q"*
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py add-child --parent "X" --name "Q" --gender male
```
- Use `--gender male` for son/boy/man.
- Use `--gender female` for daughter/girl/woman.
- Optional: `--nickname "..."`, `--life "..."`, `--late`, `--position start|end|before:<id>|after:<id>`, `--spouse-name "..."`.

### 2. Multiple children with implied gender — *"Y has Q, P, S and P is a boy"*
Notice: only boys are named, so **the rest are automatically girls**.
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py add-children --parent "Y" --names "Q,P,S" --boys "P"
```
Result: `Q` = Female, `P` = Male, `S` = Female.

Similarly, *"Y has Q, P, S and Q is a girl"* (**the rest are automatically boys**):
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py add-children --parent "Y" --names "Q,P,S" --girls "Q"
```
Result: `Q` = Female, `P` = Male, `S` = Male.

If all children share one gender (e.g., *"Y has A, B, both daughters"*):
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py add-children --parent "Y" --names "A,B" --default-gender female
```

### 3. Spouse — *"X is married to Y"* / *"X's wife is Y"* / *"X's husband is Y"*
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py add-spouse --person "X" --name "Y"
```
Gender flips automatically from `X`'s gender. Optional: `--nickname`, `--life`, `--late`.

### 4. Parent — *"X's father is F"* / *"X's mother is M"*
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py add-parent --person "X" --name "F" --role father
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py add-parent --person "X" --name "M" --role mother
```
Automatically replaces an `"Unknown"` placeholder parent in place if one exists, or attaches as spouse to the existing single parent.

### 5. In-law — *"K's mother-in-law name is R"*
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py add-inlaw --person "K" --relation mother-in-law --name "R"
```
Supported `--relation` values:
- `mother-in-law` — fills/adds mother of `K`'s spouse
- `father-in-law` — fills/adds father of `K`'s spouse
- `brother-in-law` — adds brother of `K`'s spouse (creates virtual unnamed parents if needed)
- `sister-in-law` — adds sister of `K`'s spouse (creates virtual unnamed parents if needed)
- `son-in-law` / `daughter-in-law` — attaches to `K`'s unmarried daughter/son if unambiguous

### 6. Sibling (no known parents OK!) — *"T has a sibling sister called Q"*
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py add-sibling --person "T" --name "Q" --gender female
```
- If `T` has no parents yet, this automatically adds a virtual pair of unnamed parents above `T` and `Q`.
- A newly created branch gets an inferred label; after that, its `FAMILY_DB.branches` label is authoritative.
- Use `--elder` to place `Q` immediately before `T`, or `--younger` immediately after `T`.

### 7. Aunt or Uncle (no known grandparents OK!) — *"B has an aunt called Q"*
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py add-aunt-uncle --person "B" --name "Q" --gender female
```
- Use `--gender male` for uncle.
- Optional: `--side paternal` (father's side) or `--side maternal` (mother's side). If omitted, picks whichever parent already connects to grandparents, or defaults to the primary parent.
- Automatically creates virtual unnamed parents and/or virtual unnamed grandparents if missing; a newly created branch gets an inferred label.

### 8. New Standalone Branch Root
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py add-root --name "Arthur Bennett" --gender male --spouse-name "Clara Bennett"
```

## Verification Step

After adding a person, inspect with `show` or run `validate`:
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py show "Q"
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py validate
```

If exit code is `2` (ambiguous name), pick the exact `id=...` printed and re-run.
