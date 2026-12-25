---
name: family-tree-order-children
description: >-
  Reorder siblings, children birth order, and serial marriages in the Family
  Tree (v2 schema). Use for prompts like "T's kids are in sequence R B H K",
  "B is elder than H", "move B before H", "swap B and K", "reverse T's kids
  order", or "reorder X's marriages".
---

# Order Children & Marriages (v2 CLI)

Birth order matches the exact order of IDs inside the parent marriage's `children` array (`marriages[mid].children`).
If a parent has multiple marriages, pass `--marriage <id>` (printed when exit code is `2`).

## Step 1: Check Current Order First

```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py kids "T"
```
(Or `siblings "B"` if you only know one child.)

## Prompt → Command Cheat Sheet

### 1. Exact full sequence — *"T's kids are in sequence R B H K"*
Accepts commas, spaces, or arrows (`"R,B,H,K"`, `"R B H K"`, or `"R -> B -> H -> K"`):
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py set-kids-order --parent "T" --order "R,B,H,K"
```
Add `--strict` to error if any existing child is omitted.

### 2. Relative statement — *"B is elder than H"*
Moves `B` immediately before `H` and prints **Before** and **After**:
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py place-kid --elder "B" --younger "H"
```
Always inspect the `After:` line! If two siblings simply need to trade places (e.g., `R -> K -> H -> B` → `R -> B -> H -> K`), use `swap-kids`:
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py swap-kids --a "B" --b "K"
```

### 3. Move one child to an exact slot
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py place-kid --person "B" --before "H"
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py place-kid --person "B" --after "R"
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py place-kid --person "B" --first
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py place-kid --person "B" --last
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py place-kid --person "B" --index 1
```

### 4. Reverse order
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py reverse-kids --parent "T"
```

### 5. Reorder serial marriages for a person
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py reorder-marriages --person "X" --order "m_first,m_second"
```

## Verify
Confirm the printed `After:` sequence matches the request; otherwise run `set-kids-order` with the exact list or `restore` to undo.
