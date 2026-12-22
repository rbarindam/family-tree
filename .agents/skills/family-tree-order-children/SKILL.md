---
name: family-tree-order-children
description: >-
  Reorder siblings and children birth order in the Family Tree. Use for prompts
  like "T's kids are in sequence R B H K", "B is elder than H", "move B before H",
  "swap B and K", or "reverse T's kids order".
---

# Order Children & Siblings

Birth order in the visual tree matches the exact order of IDs inside the parent's `kids` array.
Always use `.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py`.

## Step 1: Always Check Current Order First

```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py kids "T"
```
(Or `siblings "B"` if you only know one sibling's name.)

## Prompt → Command Cheat Sheet

### 1. Exact full sequence — *"T's kids are in sequence R B H K"*
Accepts commas, spaces, or arrows (`"R,B,H,K"`, `"R B H K"`, or `"R -> B -> H -> K"`):
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py set-kids-order --parent "T" --order "R,B,H,K"
```
Add `--strict` if you want an error when any existing child is omitted.

### 2. Relative statement — *"B is elder than H"*
Moves `B` immediately before `H` and prints **Before** and **After**:
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py place-kid --elder "B" --younger "H"
```
> **Important edge case**: If the current order is `R -> K -> H -> B` and the expected order is `R -> B -> H -> K`, moving `--elder B --younger H` produces `R -> K -> B -> H` (because it does not guess that `K` should also move).
> Always inspect the printed `After:` line! When `B` and `K` simply need to trade places, run `swap-kids`:

```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py swap-kids --a "B" --b "K"
```
Result: `R -> B -> H -> K`.

### 3. Move one child to an exact slot
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py place-kid --person "B" --before "H"
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py place-kid --person "B" --after "R"
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py place-kid --person "B" --first
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py place-kid --person "B" --last
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py place-kid --person "B" --index 1
```

### 4. Reverse order (if entered youngest-to-oldest)
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py reverse-kids --parent "T"
```

## Verification

Confirm the printed `After:` sequence matches the user's request. If it does not, run `set-kids-order` with the exact full list or `restore` to undo.
