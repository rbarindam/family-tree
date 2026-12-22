---
name: family-tree-validate-and-query
description: >-
  Query, inspect, validate, and repair the Family Tree database. Use for
  searching people, showing family details, listing siblings/children/branches,
  finding shortest relationship paths between two relatives, auditing stats,
  validating integrity, renaming branches, or repairing broken links.
---

# Validate & Query Family Tree

Always run via `.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py`.

## Commands

### Find matching people (ID, name, or nickname)
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py find "Clara"
```

### Show full person card (parents, spouse, siblings, children)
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

### List branches & rename a branch
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py branches
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py rename-branch --branch "unknown_abc" --label "Carter Branch"
```

### Summary stats & integrity check
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py stats
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py validate
```

### Auto-repair asymmetric/dangling links & add missing branch entries
```bash
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py --dry-run repair
.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py repair
```
