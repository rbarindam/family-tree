/* ============================================================================
 * Family Tree v2 — SPA Coordinator
 * Connects server API (/api/db, /api/save, /api/shutdown with 45s timeout),
 * Undo/Redo hotkeys & buttons, Power button safety flush, theme toggle,
 * hash routing, global search, and live graph rebuilds on every edit.
 * ============================================================================ */

(function() {
    'use strict';

    const THEME_KEY = 'family-tree-theme';
    const SHUTDOWN_TIMEOUT_MS = 45000;

    function safeGetThemeMode() {
        try {
            const val = localStorage.getItem(THEME_KEY);
            return val === 'light' || val === 'dark' || val === 'auto' ? val : 'auto';
        } catch (_) {
            return 'auto';
        }
    }

    function safeSetThemeMode(value) {
        try { localStorage.setItem(THEME_KEY, value); } catch (_) { /* ignore */ }
    }

    function resolveTheme(mode) {
        if (mode === 'light' || mode === 'dark') return mode;
        const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
        return mq && mq.matches ? 'light' : 'dark';
    }

    function applyThemeMode(mode) {
        const theme = resolveTheme(mode);
        document.documentElement.setAttribute('data-theme-mode', mode);
        document.documentElement.setAttribute('data-theme', theme);
        const btn = document.getElementById('btn-theme');
        if (btn) {
            const label = mode === 'auto'
                ? 'Theme: Auto (follows system)'
                : (mode === 'light' ? 'Theme: Light' : 'Theme: Dark');
            btn.title = label;
            btn.setAttribute('aria-label', label);
        }
    }

    function initTheme() {
        const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
        applyThemeMode(safeGetThemeMode());
        if (mq && mq.addEventListener) {
            mq.addEventListener('change', () => {
                if (safeGetThemeMode() === 'auto') {
                    applyThemeMode('auto');
                }
            });
        }
    }

    function toggleTheme() {
        const current = safeGetThemeMode();
        const next = current === 'auto' ? 'light' : (current === 'light' ? 'dark' : 'auto');
        safeSetThemeMode(next);
        applyThemeMode(next);
    }

    function setHashSilent(hash) {
        if (location.hash === hash) return;
        try { history.replaceState(null, '', hash); } catch (_) { location.hash = hash; }
    }

    function parseInitialRoute() {
        const rawHash = (location.hash || '').replace(/^#/, '');
        const params = new URLSearchParams(location.search);

        if (rawHash.startsWith('link')) {
            const parts = rawHash.split('/').filter(Boolean);
            return {
                mode: 'link',
                from: parts[1] ? decodeURIComponent(parts[1]) : params.get('from'),
                to: parts[2] ? decodeURIComponent(parts[2]) : params.get('to')
            };
        }
        if (rawHash.startsWith('path/')) {
            const parts = rawHash.split('/').filter(Boolean);
            return {
                mode: 'path',
                from: parts[1] ? decodeURIComponent(parts[1]) : null,
                to: parts[2] ? decodeURIComponent(parts[2]) : null
            };
        }
        if (rawHash.startsWith('focus=')) {
            return { mode: 'tree', focus: decodeURIComponent(rawHash.slice(6)) };
        }
        if (params.get('from') || params.get('to')) {
            return { mode: 'link', from: params.get('from'), to: params.get('to') };
        }
        return { mode: 'tree', focus: params.get('focus') || null };
    }

    function showToast(message, kind = 'info', duration = 3600) {
        const root = document.getElementById('toast-root');
        if (!root) return;
        const el = document.createElement('div');
        el.className = `toast is-${kind}`;
        el.textContent = message;
        root.appendChild(el);

        let hovered = false;
        let expired = false;
        el.addEventListener('mouseenter', () => {
            hovered = true;
        });
        el.addEventListener('mouseleave', () => {
            hovered = false;
            if (expired) el.remove();
        });
        setTimeout(() => {
            expired = true;
            if (!hovered && !el.matches(':hover')) el.remove();
        }, duration);
    }

    function showServerStoppedOverlay() {
        const overlay = document.createElement('div');
        overlay.className = 'server-stopped-overlay';
        const card = document.createElement('div');
        card.className = 'server-stopped-card';
        card.innerHTML = `
            <h2 style="margin:0;font-size:20px;">Server Stopped Safely</h2>
            <p style="margin:0;font-size:13.5px;color:var(--text-secondary);line-height:1.5;">
                All pending changes were saved and verified. You can close this browser tab now.
            </p>
        `;
        overlay.appendChild(card);
        document.body.appendChild(overlay);
    }

    function renderSetupState() {
        const viewport = document.getElementById('tree-viewport');
        ['global-search-wrap', 'btn-random', 'btn-arrange', 'btn-print-pdf', 'history-btns', 'fab-dock'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.classList.add('hidden');
        });
        const modeLinkBtn = document.getElementById('mode-link');
        if (modeLinkBtn) modeLinkBtn.disabled = true;
        const controls = document.querySelector('.tree-controls');
        if (controls) controls.classList.add('hidden');
        if (!viewport) return;
        viewport.innerHTML = `
            <div class="setup-shell">
                <div class="setup-card glass-pill">
                    <div class="setup-eyebrow">No Family Database Loaded</div>
                    <h1 class="setup-title">Connect your family data to get started</h1>
                    <p class="setup-copy">
                        This repository keeps code separate from personal data. Launch with
                        <code>Start-Family-Tree.command</code> for iCloud Drive, or run <code>server.py</code>
                        directly for local <code>db/</code> testing.
                    </p>
                    <div class="setup-commands">
                        <div class="setup-cmd">
                            <span>Run with your private data folder</span>
                            <code>python3 server.py --db "/path/to/Family Tree" --open</code>
                        </div>
                        <div class="setup-cmd">
                            <span>Preview with the included sample dataset</span>
                            <code>python3 server.py --db docs/demo/db --open</code>
                        </div>
                    </div>
                </div>
            </div>
        `;
    }

    async function loadInitialPayload() {
        const fallbackDb = typeof FAMILY_DB !== 'undefined' ? FAMILY_DB : null;
        if (location.protocol === 'file:') {
            return { db: fallbackDb, imageIds: [], serverAvailable: false, writable: false };
        }
        try {
            const resp = await fetch('/api/db', { cache: 'no-store' });
            if (resp.ok) {
                const json = await resp.json();
                if (json && json.ok && json.db) {
                    return {
                        db: json.db,
                        imageIds: json.imageIds || [],
                        serverAvailable: true,
                        writable: !!json.writable
                    };
                }
            }
        } catch (_) {
            /* fallback to script-loaded FAMILY_DB */
        }
        return { db: fallbackDb, imageIds: [], serverAvailable: false, writable: false };
    }

    initTheme();

    window.addEventListener('DOMContentLoaded', async () => {
        const themeBtn = document.getElementById('btn-theme');
        themeBtn.addEventListener('click', toggleTheme);

        const loaded = await loadInitialPayload();
        const rawDb = loaded.db;
        const isV2 = rawDb && rawDb.version === 2 && rawDb.people && !Array.isArray(rawDb.people) && Object.keys(rawDb.people).length > 0;

        if (!isV2) {
            renderSetupState();
            return;
        }

        const undoBtn = document.getElementById('btn-undo');
        const redoBtn = document.getElementById('btn-redo');
        const powerBtn = document.getElementById('btn-power');
        const modeTreeBtn = document.getElementById('mode-tree');
        const modeLinkBtn = document.getElementById('mode-link');
        const topSearchWrap = document.getElementById('global-search-wrap');
        const randomBtn = document.getElementById('btn-random');
        const arrangeBtn = document.getElementById('btn-arrange');
        const printPdfBtn = document.getElementById('btn-print-pdf');
        const fabDock = document.getElementById('fab-dock');
        const treeViewEl = document.getElementById('view-tree');
        const linkViewEl = document.getElementById('view-link');

        let store = null;
        let graph = null;
        let treeView = null;
        let linkView = null;
        let globalSearch = null;
        let currentMode = 'tree';

        function syncHistoryButtons() {
            undoBtn.disabled = !store.canUndo();
            redoBtn.disabled = !store.canRedo();
        }

        function rebuildAndRefresh(nextDb) {
            graph = window.FamilyGraph.buildGraph(nextDb, (pid) => store.getImageUrl(pid));
            if (treeView) treeView.setGraph(graph);
            if (linkView) linkView.setGraph(graph);
            if (globalSearch) globalSearch.setGraph(graph);
            syncHistoryButtons();
        }

        store = window.FamilyStore.create(rawDb, {
            imageIds: loaded.imageIds,
            serverAvailable: loaded.serverAvailable,
            writable: loaded.writable,
            onChange: (nextDb) => rebuildAndRefresh(nextDb),
            onSaveStatus: (status, detail) => {
                if (status === 'error') {
                    showToast(`Save failed: ${detail}`, 'error', 6000);
                } else if (status === 'local') {
                    // Silent in offline file:// mode
                }
            }
        });

        graph = window.FamilyGraph.buildGraph(store.getDb(), (pid) => store.getImageUrl(pid));

        function switchMode(mode) {
            currentMode = mode;
            const isTree = mode === 'tree';
            treeViewEl.classList.toggle('is-hidden', !isTree);
            linkViewEl.classList.toggle('is-hidden', isTree);
            modeTreeBtn.classList.toggle('is-active', isTree);
            modeLinkBtn.classList.toggle('is-active', !isTree);
            topSearchWrap.classList.toggle('hidden', !isTree);
            randomBtn.classList.toggle('hidden', !isTree);
            arrangeBtn.classList.toggle('hidden', !isTree);
            printPdfBtn.classList.toggle('hidden', !isTree);
            if (fabDock) fabDock.classList.toggle('hidden', !isTree);
            if (!isTree && linkView) linkView.redrawIfVisible();
        }

        treeView = window.FamilyTreeView.create({
            store,
            initialGraph: graph,
            viewport: document.getElementById('tree-viewport'),
            world: document.getElementById('tree-world'),
            lanesEl: document.getElementById('gen-lanes'),
            edgesSvg: document.getElementById('tree-edges'),
            nodesEl: document.getElementById('tree-nodes'),
            previewEl: document.getElementById('hover-preview'),
            zoomPctEl: document.getElementById('zoom-pct'),
            countsPillEl: document.getElementById('counts-pill'),
            printSheetEl: document.getElementById('print-sheet'),
            dockEl: document.getElementById('selection-dock'),
            trashBtn: document.getElementById('btn-trash'),
            newPersonBtn: document.getElementById('btn-new-person'),
            findLinkNavBtn: modeLinkBtn,
            ghostLayer: document.getElementById('drag-ghost-layer'),
            modalRoot: document.getElementById('modal-root'),
            onOpenLink: (fromId, toId) => {
                switchMode('link');
                linkView.setEndpoints(fromId, toId, true);
            },
            onSelectionChange: (sel) => {
                if (currentMode !== 'tree') return;
                if (!sel) setHashSilent('#tree');
                else if (sel.mode === 'person') setHashSilent(`#focus=${encodeURIComponent(sel.personId)}`);
                else if (sel.mode === 'path') setHashSilent(`#path/${encodeURIComponent(sel.fromId)}/${encodeURIComponent(sel.toId)}`);
            },
            onToast: showToast
        });

        linkView = window.FamilyLinkView.create({
            graph,
            rootEl: linkViewEl,
            fromInput: document.getElementById('link-from-input'),
            fromClear: document.getElementById('link-from-clear'),
            fromDropdown: document.getElementById('link-from-dropdown'),
            fromChip: document.getElementById('link-from-chip'),
            toInput: document.getElementById('link-to-input'),
            toClear: document.getElementById('link-to-clear'),
            toDropdown: document.getElementById('link-to-dropdown'),
            toChip: document.getElementById('link-to-chip'),
            swapBtn: document.getElementById('btn-swap'),
            findBtn: document.getElementById('btn-find'),
            showOnTreeBtn: document.getElementById('btn-show-on-tree'),
            summaryEl: document.getElementById('link-summary'),
            stageEl: document.getElementById('link-stage'),
            svgEl: document.getElementById('link-svg'),
            rowsEl: document.getElementById('link-rows'),
            onJumpToPerson: (personId) => {
                switchMode('tree');
                treeView.selectPerson(personId, { frame: true, updateHash: true });
            },
            onShowPathOnTree: (fromId, toId) => {
                switchMode('tree');
                treeView.highlightPath(fromId, toId, true);
            },
            onRouteChange: (fromId, toId) => {
                if (currentMode === 'link') {
                    setHashSilent(`#link/${encodeURIComponent(fromId)}/${encodeURIComponent(toId)}`);
                }
            }
        });

        globalSearch = window.FamilySearch.create({
            input: document.getElementById('global-search-input'),
            clearBtn: document.getElementById('global-search-clear'),
            dropdown: document.getElementById('global-search-dropdown'),
            graph,
            enableGlobalHotkey: true,
            onSelect: (person) => {
                if (currentMode !== 'tree') switchMode('tree');
                treeView.selectPerson(person.id, { frame: true, updateHash: true });
            }
        });

        // Undo / Redo buttons + keyboard shortcuts (Cmd/Ctrl+Z, Cmd/Ctrl+Shift+Z, Ctrl+Y)
        const triggerUndo = async () => {
            const label = await store.undo();
            if (label) showToast(`Undid: ${label}`, 'info', 1800);
            syncHistoryButtons();
        };
        const triggerRedo = async () => {
            const label = await store.redo();
            if (label) showToast(`Redid: ${label}`, 'info', 1800);
            syncHistoryButtons();
        };
        undoBtn.addEventListener('click', triggerUndo);
        redoBtn.addEventListener('click', triggerRedo);

        window.addEventListener('keydown', (e) => {
            const tag = (document.activeElement && document.activeElement.tagName) || '';
            if (tag === 'INPUT' || tag === 'TEXTAREA') return;
            const modalOpen = !document.getElementById('modal-root').classList.contains('hidden');
            if (modalOpen) return;

            const mod = e.metaKey || e.ctrlKey;
            if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
                e.preventDefault();
                triggerUndo();
            } else if ((mod && e.key.toLowerCase() === 'z' && e.shiftKey) || (e.ctrlKey && e.key.toLowerCase() === 'y')) {
                e.preventDefault();
                triggerRedo();
            }
        });

        // Floating Circular Power Button:
        //  - Flush pending/batched saves first
        //  - Disable immediately on click; re-enable ONLY if server reports failure
        //  - Explicitly prevent shutdown if local-to-iCloud sync fails and show error to retry
        //  - If no response from server in 45s, reload page!
        if (!loaded.serverAvailable) {
            powerBtn.disabled = true;
            powerBtn.title = 'Static mode (no local server running)';
        } else {
            powerBtn.addEventListener('click', async () => {
                if (powerBtn.disabled) return;
                powerBtn.disabled = true;
                powerBtn.classList.add('is-stopping');

                const controller = new AbortController();
                const timeoutId = setTimeout(() => {
                    controller.abort();
                    location.reload();
                }, SHUTDOWN_TIMEOUT_MS);

                try {
                    // Wait for all pending/batched saves & image uploads first
                    await store.flushSaves();

                    const resp = await fetch('/api/shutdown', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: '{}',
                        signal: controller.signal
                    });
                    const data = await resp.json().catch(() => ({}));
                    clearTimeout(timeoutId);

                    if (!resp.ok || !data.ok) {
                        powerBtn.disabled = false;
                        powerBtn.classList.remove('is-stopping');
                        showToast(data.error || `Shutdown aborted (HTTP ${resp.status}). Fix the issue and retry.`, 'error', 9000);
                        return;
                    }

                    powerBtn.classList.remove('is-stopping');
                    showServerStoppedOverlay();
                } catch (err) {
                    clearTimeout(timeoutId);
                    if (err && err.name === 'AbortError') {
                        location.reload();
                        return;
                    }
                    powerBtn.disabled = false;
                    powerBtn.classList.remove('is-stopping');
                    showToast(`Shutdown failed: ${err.message || err}. Retry when ready.`, 'error', 9000);
                }
            });
        }

        modeTreeBtn.addEventListener('click', () => {
            switchMode('tree');
            const sel = treeView.getActiveSelection();
            if (!sel) setHashSilent('#tree');
            else if (sel.mode === 'person') setHashSilent(`#focus=${encodeURIComponent(sel.personId)}`);
            else if (sel.mode === 'path') setHashSilent(`#path/${encodeURIComponent(sel.fromId)}/${encodeURIComponent(sel.toId)}`);
        });

        modeLinkBtn.addEventListener('click', () => {
            const active = treeView.getActiveSelection();
            switchMode('link');
            const existing = linkView.getEndpoints();
            if (active && active.mode === 'person') {
                linkView.setEndpoints(active.personId, existing.toId, true);
            } else if (active && active.mode === 'path') {
                linkView.setEndpoints(active.fromId, active.toId, true);
            } else {
                linkView.setEndpoints(existing.fromId, existing.toId, true);
            }
        });

        randomBtn.addEventListener('click', () => {
            const nextId = graph.getRandomPersonId();
            if (nextId) treeView.selectPerson(nextId, { frame: true, updateHash: true });
        });

        arrangeBtn.addEventListener('click', () => treeView.optimizeBranches());
        printPdfBtn.addEventListener('click', () => treeView.printPdf());
        document.getElementById('btn-zoom-in').addEventListener('click', () => treeView.zoomIn());
        document.getElementById('btn-zoom-out').addEventListener('click', () => treeView.zoomOut());
        document.getElementById('zoom-pct').addEventListener('click', () => {
            if (Math.round(treeView.getScale() * 100) !== 100) {
                treeView.setZoom(1, true);
            } else {
                treeView.fitAll(true);
            }
        });

        function applyCurrentRoute() {
            const route = parseInitialRoute();
            if (route.mode === 'link') {
                switchMode('link');
                linkView.setEndpoints(route.from, route.to, false);
            } else if (route.mode === 'path' && route.from && route.to) {
                switchMode('tree');
                treeView.highlightPath(route.from, route.to, false);
            } else {
                switchMode('tree');
                if (route.focus && graph.byPersonId.has(route.focus)) {
                    treeView.selectPerson(route.focus, { frame: true, updateHash: false });
                } else {
                    treeView.clearSelection(false);
                    treeView.fitAll(false);
                }
            }
        }

        window.addEventListener('hashchange', applyCurrentRoute);
        syncHistoryButtons();
        applyCurrentRoute();
    });
})();
