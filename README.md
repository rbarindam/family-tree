# Family Tree

A zero-dependency, local-first interactive family tree explorer with dual-side lineage highlighting, shortest-path relationship tracing, a lightweight `localhost` mini server, and deterministic AI skills for effortless, safe editing.

> **GitHub Pages introduction:** [`docs/index.html`](docs/index.html) (configure GitHub Pages to serve `/docs` from `main`).

![Family Tree dual-side lineage highlight](docs/assets/tree-highlight-dark.png)

## Highlights

- **Single-canvas full tree**: Renders every couple and individual across all generations in aligned `Gen I–V` lanes with smooth pan, scroll-wheel/pinch zoom, semantic overview zoom, leaf shelves, and hover portrait previews.
- **Dual-side highlighting & dimming**: Click any person to highlight both paternal (blue) and maternal/spouse (violet) ancestor lineages to the left and all descendants to the right while softly dimming unrelated branches — zero clearing or re-rendering.
- **Shortest-path Find Link**: Switch to **Find Link** to trace the shortest BFS relationship chain between any two relatives in a snake zigzag layout with glowing color-coded SVG arrows, **Swap**, click-to-focus cards, and **Highlight on Tree**.
- **Local `localhost` mini server**: Double-click `Start-Family-Tree.command` on macOS (or run `python3 server.py --open`) to serve your tree on `http://localhost:8765/` and open it automatically in your default browser once ready.
- **Private data stays outside Git**: Store your real `data.js` and `images/` in iCloud Drive or any private folder; the public repository contains only code, AI skills, docs, and fictional demo data.
- **Editable branch naming**: Branch labels are read from `FAMILY_DB.branches`; new entries are inferred when a branch is added, and remain unchanged when people are renamed.
- **Deterministic AI skills (even for small local models)**: Seven focused skills under [`.agents/skills/`](.agents/skills/) wrap a backup-safe, validated Python CLI so natural-language edits become single atomic commands.
- **Dark & light themes**: Instant system theme matching (zero theme flash) with a manual toggle persisted in `localStorage`.
- **Legacy bookmarks**: `tree/index.html` and `link/index.html` redirect cleanly (`?focus=...`, `?from=...&to=...`).

| Full Tree (Light Theme) | Find Link (Shortest Path) |
| :---: | :---: |
| ![Family Tree light theme](docs/assets/tree-light.png) | ![Find Link dark theme](docs/assets/link-dark.png) |

## Quick Start

Requires **Python 3** (no `pip install` or Node build step needed).

### 1. Preview immediately with the fictional demo dataset

```bash
python3 server.py --db docs/demo/db --open
```

This opens `http://localhost:8765/` showing a 52-person fictional family tree across 3 interconnected branches and 5 generations.

### 2. Connect your private family data

Place your `data.js` and optional `images/<id>.jpg` portraits in a private folder (for example, `Family Tree` in iCloud Drive), then either:

- **Option A (Recommended): symlink it as gitignored `db`**
  ```bash
  ln -s "$HOME/Library/Mobile Documents/com~apple~CloudDocs/Family Tree" db
  ```
  Then double-click **`Start-Family-Tree.command`** in Finder (or run `./Start-Family-Tree.command`) anytime.

- **Option B: pass `--db` directly to `server.py`**
  ```bash
  python3 server.py --db "/path/to/Family Tree" --open
  ```

> If no database is configured, the app displays a friendly setup guide instead of throwing errors. You can also open `index.html` directly over `file://` when a local `db/data.js` exists.

## AI Skills & Data Editing CLI

Never hand-edit `data.js`. Use the stdlib Python CLI directly or via any coding assistant reading [`AGENTS.md`](AGENTS.md) and [`.agents/skills/`](.agents/skills/).

Every mutating command:
- creates a timestamped backup in `<db>/backups/` (keeps the latest 30),
- validates IDs, links, gender, and cycle freedom before writing,
- writes atomically via temp file + `os.replace`,
- disambiguates duplicate names cleanly (exit code `2`),
- infers a branch label when a new branch is added; existing labels in `FAMILY_DB.branches` stay authoritative.

| Example Prompt | Skill | Command |
| --- | --- | --- |
| *"x has a son named q"* | [`family-tree-add-relative`](.agents/skills/family-tree-add-relative/SKILL.md) | `add-child --parent X --name Q --gender male` |
| *"y has q, p, s and p is a boy"* (rest inferred as girls) | [`family-tree-add-relative`](.agents/skills/family-tree-add-relative/SKILL.md) | `add-children --parent Y --names "Q,P,S" --boys "P"` |
| *"K's mother-in-law name is R"* | [`family-tree-add-relative`](.agents/skills/family-tree-add-relative/SKILL.md) | `add-inlaw --person K --relation mother-in-law --name R` |
| *"T has a sibling sister called Q"* (creates virtual parents) | [`family-tree-add-relative`](.agents/skills/family-tree-add-relative/SKILL.md) | `add-sibling --person T --name Q --gender female` |
| *"B has an aunt called Q"* (creates virtual grandparents) | [`family-tree-add-relative`](.agents/skills/family-tree-add-relative/SKILL.md) | `add-aunt-uncle --person B --name Q --gender female` |
| *"T died in 2021"* | [`family-tree-update-person`](.agents/skills/family-tree-update-person/SKILL.md) | `mark-deceased T --year 2021` |
| *"G died yesterday"* | [`family-tree-update-person`](.agents/skills/family-tree-update-person/SKILL.md) | `mark-deceased G --relative yesterday` |
| *"T's surname is Carter"* | [`family-tree-update-person`](.agents/skills/family-tree-update-person/SKILL.md) | `update T --surname Carter` |
| *"T's kids are in sequence R B H K"* | [`family-tree-order-children`](.agents/skills/family-tree-order-children/SKILL.md) | `set-kids-order --parent T --order "R,B,H,K"` |
| *"B is elder than H"* / swap siblings | [`family-tree-order-children`](.agents/skills/family-tree-order-children/SKILL.md) | `place-kid --elder B --younger H` / `swap-kids --a B --b K` |
| *"How are A and B related?"* / validate | [`family-tree-validate-and-query`](.agents/skills/family-tree-validate-and-query/SKILL.md) | `path A B` / `validate` / `repair` |
| *"Check missing photos"* / add photo / rename ID | [`family-tree-manage-photos`](.agents/skills/family-tree-manage-photos/SKILL.md) | `check-photos` / `add-photo` / `rename-id` |
| *"Resize oversized photos"* | [`family-tree-resize-photos`](.agents/skills/family-tree-resize-photos/SKILL.md) | `resize-photos` |
| *"Clean up full-size photo duplicates"* | [`family-tree-cleanup-photo-duplicates`](.agents/skills/family-tree-cleanup-photo-duplicates/SKILL.md) | `cleanup-photo-duplicates` |
| *"Start server"* / preview demo data | [`family-tree-server-and-demo`](.agents/skills/family-tree-server-and-demo/SKILL.md) | `server.py --db docs/demo/db --open` |

Run commands with `.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py ...` (or `python3`). Prefix any command with `--dry-run` to preview without saving, `--json` for structured output, or `--db <path>` to target another dataset. Run `restore` to undo the latest edit.

## Repository Structure

```text
family-tree/
├── index.html                  # Main single-page app (Tree & Link views)
├── server.py                   # Zero-dependency localhost mini server
├── Start-Family-Tree.command   # Double-click macOS launcher
├── AGENTS.md                   # Quick skill routing table for AI agents
├── scripts/                    # Graph engine, tree view, link view, search, router
├── styles/                     # Static CSS (base, tree, link) with dark/light themes
├── tree/ & link/               # Legacy URL bookmark redirects
├── .agents/skills/             # 7 focused skills + deterministic Python CLI
├── docs/                       # Stylized GitHub Pages introduction site
│   ├── index.html, styles.css, script.js
│   ├── assets/                 # Showcase screenshots rendered from demo data
│   └── demo/db/data.js         # Fictional sample database (52 people, 5 generations)
└── db -> <private folder>      # Gitignored local symlink (never committed)
```

## Updating the Demo & GitHub Pages

The fictional sample database lives permanently in [`docs/demo/db/data.js`](docs/demo/db/data.js) so you can refresh screenshots or preview new UI features without regenerating test data:

```bash
python3 server.py --db docs/demo/db --open
```

When deploying GitHub Pages, set **Settings → Pages → Source** to `main` branch and `/docs` folder.

## Keyboard Shortcuts

- `/` or `Ctrl+Shift+F`: Focus search
- `ArrowUp` / `ArrowDown` + `Enter`: Navigate search results
- `Double-click` a card or press **Frame**: Zoom to highlighted family
- `0`: Fit entire tree on screen
- `+` / `-`: Zoom in / out
- `Esc`: Clear highlight / close dropdown

## Credits & License

Originally inspired by [alectoraj/family-tree-template](https://github.com/alectoraj/family-tree-template). Released under the [MIT License](LICENSE).
