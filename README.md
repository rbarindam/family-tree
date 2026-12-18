# family-tree

A fully static, zero-server family tree explorer across multiple connected branches. Open [`index.html`](index.html) directly in any browser — no local server, build step, or internet connection required.

For the public template, see [alectoraj/family-tree-template](https://github.com/alectoraj/family-tree-template).

## Features

- **Full tree on a single page**: Renders all couples and individuals across all generations simultaneously with smooth pan, scroll-wheel/pinch zoom, and semantic overview zoom.
- **Dual-side highlighting & dimming**: Click any person or card to highlight their complete ancestor lineages (left) and descendants (right) while softly dimming unrelated branches — no clearing or re-rendering.
- **Overview hover preview**: Hover over any card while zoomed out to see a crisp full-size portrait card.
- **Frame & search**: Search by name or nickname (press `/` or `Ctrl+Shift+F`), jump with arrow keys + `Enter`, double-click a card (or press **Frame**) to zoom to its highlighted family, press `0` to fit the entire tree, or `Esc` to clear.
- **Family Link (shortest path)**: Switch to **Find Link** to trace the shortest relationship path between any two relatives in a zigzag layout with animated color-coded SVG arrows, **Swap**, click-to-focus cards, and **Highlight on Tree**.
- **Static CSS & themes**: Pure static CSS (`styles/base.css`, `styles/tree.css`, `styles/link.css`) with automatic system theme matching and a manual light/dark toggle.
- **Legacy bookmarks**: `tree/index.html` and `link/index.html` redirect cleanly using relative paths (`?focus=...`, `?from=...&to=...`).

## Structure

- `index.html` — main single-page app
- `db/data.js` & `db/images/` — pure family database (`FAMILY_DB`: branches, merge anchors, and people grouped by branch) and portraits (kept intact)
- `styles/` — static stylesheets (no SCSS compilation required)
- `scripts/` — generic graph engine (normalization, validation, layout, BFS pathfinding), search widget, full-tree view, link view, and app router
