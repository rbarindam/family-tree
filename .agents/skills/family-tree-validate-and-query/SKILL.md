---
name: family-tree-validate-and-query
description: >-
  Query, inspect, validate, and repair the Family Tree (v2 schema) database.
  Use for searching people, showing family details, listing
  siblings/children/branches, finding shortest relationship paths between two
  relatives, auditing stats, validating integrity, renaming branches, pinning
  branch generations, or repairing broken links.
---

# Validate & Query Family Tree (v2 CLI)

Always run via `.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py`.

## Commands

### Find matching people (ID, name, or nickname)
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py find "Clara"
```

### Show full person card (parents, marriages, siblings, children, status badges)
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py show "Clara"
```

### List siblings or children in birth order
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py siblings "Clara"
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py kids "Arthur"
```

### Shortest relationship path — *"How are A and B related?"*
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py path "A" "B"
```

### List, rename, or pin generation for branches
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py branches
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py rename-branch --branch "b_unknown_okafor" --label "Okafor Branch"
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py set-branch-gen --branch "b_arthurcarter" --pinned-gen 1
```
Pass `--pinned-gen auto` to unpin a branch back to automatic generation alignment.

### Summary stats & v2 integrity check
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py stats
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py validate
```

### Auto-repair marriage order maps, dangling links, status badges & missing branches
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py --dry-run repair
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py repair
```
